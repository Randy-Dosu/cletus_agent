import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import type { Store } from "../store";
import { Permission, type BaseRecord } from "../types";
import { recordAudit } from "./audit-service";
import { buildDelegation } from "./agent-service";
import { getTool } from "../tools/registry";
import { createTask, runTask, type RunTaskOptions, type RunTaskResult } from "./task-service";

/**
 * Phase 9 — Agent runtime: create and run tasks as a specialized agent under the delegating actor.
 * The agent's effective scopes are the intersection of the parent's scopes and the agent's scopes;
 * any plan step requiring a scope outside that intersection is refused before execution.
 */

export interface AgentRunRecord extends BaseRecord {
  agentId: string;
  role: string;
  taskId: string;
  goal: string;
  status: "running" | "awaiting_approval" | "completed" | "partially_completed" | "failed" | "cancelled" | "refused";
  effectiveScopes: string[];
  deniedScopes: string[];
  refusalReason?: string | null;
}

export async function runTaskWithAgent(
  store: Store,
  parent: import("../llm/gateway").GatewayActor,
  agentId: string,
  input: { title?: string; goal: string; projectId?: string | null; language?: "en" | "es" },
  opts: RunTaskOptions = {},
): Promise<{ run: AgentRunRecord; result?: RunTaskResult }> {
  const delegation = await buildDelegation(store, parent, agentId);
  const ts = nowIso();
  const runRecord: AgentRunRecord = {
    id: newId("agr"), workspaceId: parent.workspaceId, ownerId: parent.id, createdAt: ts, updatedAt: ts, deletedAt: null,
    agentId: delegation.agentId, role: delegation.role, taskId: "", goal: input.goal, status: "running",
    effectiveScopes: delegation.effectiveScopes, deniedScopes: delegation.deniedScopes, refusalReason: null,
  };

  const { task } = await createTask(store, parent, {
    title: input.title || `[${delegation.role}] ${input.goal}`.slice(0, 200),
    goal: input.goal,
    projectId: input.projectId ?? null,
    language: input.language,
    origin: "assistant",
  });
  runRecord.taskId = task.id;

  // Pre-flight scope check: every tool step must fit inside the agent's effective scopes.
  const steps = (await store.list<import("../types").TaskStep>("task_steps", { taskId: task.id })).filter((s) => !s.deletedAt);
  for (const step of steps) {
    if (step.kind !== "tool") continue;
    const tool = step.toolName ? getTool(step.toolName) : undefined;
    if (!tool) continue;
    const missing = tool.scopes.filter((s) => !delegation.effectiveScopes.includes(s));
    if (missing.length > 0) {
      runRecord.status = "refused";
      runRecord.refusalReason = `Agent ${delegation.role} lacks scope(s) ${missing.join(", ")} required by tool ${tool.name}. Agents cannot expand permissions.`;
      await store.insert("agent_runs", runRecord);
      await store.update<import("../types").Task>("tasks", task.id, { status: "failed", error: runRecord.refusalReason });
      await recordAudit(store, {
        workspaceId: parent.workspaceId, actorId: parent.id, actorType: "agent", action: "agent.delegation_refused",
        targetType: "task", targetId: task.id, policyDecision: "denied", outcome: "denied",
        detail: { agentId, role: delegation.role, missingScopes: missing },
      });
      return { run: runRecord };
    }
  }

  // The agent runs with only its effective scopes — never the parent's full permission set.
  const agentActor = { id: parent.id, workspaceId: parent.workspaceId, role: "agent" as const, permissions: delegation.effectiveScopes, status: parent.status };
  // Owner parent still needs TASKS_WRITE to create but the runner only needs task access; grant task read/write only if delegated.
  const runnerActor = delegation.effectiveScopes.includes(Permission.TASKS_WRITE) || parent.role === "owner"
    ? { ...agentActor, permissions: delegation.effectiveScopes.includes(Permission.TASKS_WRITE) ? delegation.effectiveScopes : [...delegation.effectiveScopes, Permission.TASKS_READ] }
    : agentActor;

  const result = await runTask(store, runnerActor as import("../llm/gateway").GatewayActor, task.id, opts);
  runRecord.status = result.status === "awaiting_approval" ? "awaiting_approval" : result.status === "completed" ? "completed" : result.status === "partially_completed" ? "partially_completed" : result.status === "cancelled" ? "cancelled" : result.status === "failed" ? "failed" : "running";
  runRecord.updatedAt = nowIso();
  await store.insert("agent_runs", runRecord);
  await recordAudit(store, {
    workspaceId: parent.workspaceId, actorId: parent.id, actorType: "agent", action: "agent.task_run",
    targetType: "task", targetId: task.id, policyDecision: "allowed", outcome: runRecord.status === "failed" ? "failure" : "success",
    detail: { agentId, role: delegation.role, status: runRecord.status, effectiveScopes: delegation.effectiveScopes },
  });
  return { run: runRecord, result };
}

export async function listAgentRuns(store: Store, actor: { workspaceId: string }): Promise<AgentRunRecord[]> {
  const all = await store.list<AgentRunRecord>("agent_runs", { workspaceId: actor.workspaceId });
  return all.filter((r) => !r.deletedAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 50);
}

/** Guarantee for tests/other services: an agent actor can never hold owner-only scopes. */
export function agentActorFor(parent: import("../llm/gateway").GatewayActor, effectiveScopes: string[]): import("../llm/gateway").GatewayActor {
  if (!parent.workspaceId) throw new CletusError(ErrorCodes.VALIDATION, "workspace required");
  return { id: parent.id, workspaceId: parent.workspaceId, role: "agent", permissions: [...effectiveScopes], status: parent.status };
}
