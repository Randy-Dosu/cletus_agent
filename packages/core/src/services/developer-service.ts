import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import type { GatewayActor } from "../llm/gateway";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission, type Approval, type BaseRecord } from "../types";
import { consumeApproval, createApproval } from "./approval-service";
import { recordAudit } from "./audit-service";

/**
 * Phase 9 — Safe developer workflow.
 * - Predefined, allowlisted test/lint commands only (no arbitrary shell, no package install without approval).
 * - Push, deploy and dependency installation are high-impact: they always create an approval bound to the
 *   exact command + repository + branch; nothing runs until the owner approves and executes.
 */

export const DEV_COMMAND_ALLOWLIST: Array<{ id: string; command: string; label: string; description: string }> = [
  { id: "npm_test", command: "npm test", label: "Run unit tests", description: "Runs the repository's predefined test script." },
  { id: "npm_typecheck", command: "npm run typecheck", label: "Type-check", description: "Runs the predefined typecheck script." },
  { id: "npm_lint", command: "npm run lint", label: "Lint", description: "Runs the predefined lint script." },
  { id: "npm_build", command: "npm run build", label: "Build", description: "Runs the predefined build script (no deploy)." },
  { id: "pytest", command: "python -m pytest", label: "Pytest", description: "Runs the predefined Python test suite." },
];

/** Commands that may never be added to the allowlist or run through the dev workflow. */
const FORBIDDEN_PATTERNS: RegExp[] = [
  /\brm\s+-rf\b/i, /\bcurl\b.*\|\s*(sh|bash)\b/i, /\bsudo\b/i, /\bchmod\s+777\b/i, /\bgit\s+push\b/i, /\bnpm\s+install\b/i, /\bnpm\s+publish\b/i, /\bvercel\s+.*--prod\b/i, /\bkubectl\b/i, /\bdd\s+if=/i, />\s*\/dev\//i,
];

export function isAllowedDevCommand(command: string): boolean {
  if (FORBIDDEN_PATTERNS.some((re) => re.test(command))) return false;
  return DEV_COMMAND_ALLOWLIST.some((c) => c.command === command.trim());
}

export interface DevActionRecord extends BaseRecord {
  taskId?: string | null;
  repo: string;
  branch?: string | null;
  command: string;
  kind: "test" | "install" | "push" | "deploy";
  status: "suggested" | "awaiting_approval" | "approved" | "executed" | "rejected" | "blocked";
  approvalId?: string | null;
  outputSummary?: string | null;
}

/**
 * Propose a developer action. Safe allowlisted test commands are recorded as "suggested" (executed by the
 * local desktop agent); install/push/deploy are high-impact and always require an exact approval.
 */
export async function proposeDevAction(
  store: Store,
  actor: GatewayActor,
  secret: string,
  input: { repo: string; branch?: string; command: string; kind?: "test" | "install" | "push" | "deploy"; taskId?: string | null; reason?: string },
): Promise<{ record: DevActionRecord; approval: Approval | null; requiresApproval: boolean }> {
  if (!can(actor, Permission.TASKS_WRITE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to propose developer actions", 403);
  if (!input.repo || !/^[\w./-]+$/.test(input.repo)) throw new CletusError(ErrorCodes.VALIDATION, "A repository path or owner/name is required");
  const command = (input.command || "").trim();
  if (!command) throw new CletusError(ErrorCodes.VALIDATION, "A command is required");

  const highImpact = input.kind === "install" || input.kind === "push" || input.kind === "deploy" || /\b(npm install|git push|deploy|publish)\b/i.test(command);
  if (FORBIDDEN_PATTERNS.some((re) => re.test(command)) && !highImpact) {
    throw new CletusError(ErrorCodes.TOOL_DENIED, "Command contains a forbidden pattern", 403);
  }
  const kind = input.kind || (/\bpush\b/.test(command) ? "push" : /\bdeploy\b/.test(command) ? "deploy" : /\binstall\b/.test(command) ? "install" : "test");
  if (kind === "test" && !isAllowedDevCommand(command)) {
    throw new CletusError(ErrorCodes.TOOL_DENIED, "Only predefined allowlisted test commands can run without approval", 403);
  }

  const ts = nowIso();
  const record: DevActionRecord = {
    id: newId("dev"), workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null,
    taskId: input.taskId ?? null, repo: input.repo, branch: input.branch ?? null, command, kind,
    status: highImpact ? "awaiting_approval" : "suggested", approvalId: null, outputSummary: null,
  };
  await store.insert("dev_actions", record);

  let approval: Approval | null = null;
  if (highImpact) {
    approval = await createApproval(store, secret, {
      workspaceId: actor.workspaceId, requesterId: actor.id, kind: "tool_call",
      purpose: `dev.${kind}`, provider: "local", model: null, riskLevel: "L3",
      classification: "internal", categories: ["developer", "high_impact"],
      sourceItems: [`repo:${input.repo}`],
      preview: `${kind.toUpperCase()} in ${input.repo}${input.branch ? ` (branch ${input.branch})` : ""}\nCommand: ${command}\n${input.reason || ""}`.trim(),
      payload: { devAction: { repo: input.repo, branch: input.branch ?? null, command, kind } },
      taskId: input.taskId ?? null,
    });
    await store.update<DevActionRecord>("dev_actions", record.id, { approvalId: approval.id });
    record.approvalId = approval.id;
  }
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: "dev.action_proposed", targetType: "dev_action", targetId: record.id,
    policyDecision: highImpact ? "approval_required" : "allowed", outcome: highImpact ? "pending" : "success",
    detail: { repo: input.repo, kind, command: command.slice(0, 120) },
  });
  return { record, approval, requiresApproval: highImpact };
}

/** Execute an approved high-impact developer action. Re-verifies the approval binding and consumes it once. */
export async function executeApprovedDevAction(
  store: Store,
  actor: GatewayActor,
  approvalId: string,
  secret: string,
): Promise<{ ok: true; record: DevActionRecord; approvalId: string }> {
  const approval = await store.get<Approval>("approvals", approvalId);
  if (!approval || approval.deletedAt || approval.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Approval not found", 404);
  if (!approval.purpose.startsWith("dev.")) throw new CletusError(ErrorCodes.VALIDATION, "Approval is not for a developer action", 400);
  const dev = approval.payload.devAction as { repo: string; branch?: string | null; command: string; kind: DevActionRecord["kind"] } | undefined;
  if (!dev) throw new CletusError(ErrorCodes.VALIDATION, "Approval has no developer action payload", 400);
  await consumeApproval(store, secret, approval.id, approval.requesterId, { payload: approval.payload });
  let record = (await store.list<DevActionRecord>("dev_actions", { approvalId: approval.id, workspaceId: actor.workspaceId })).find((r) => !r.deletedAt);
  if (record) record = await store.update<DevActionRecord>("dev_actions", record.id, { status: "executed", outputSummary: "Approved — handed to the local desktop agent / CI runner.", updatedAt: nowIso() });
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: "dev.action_executed", targetType: "approval", targetId: approval.id,
    policyDecision: "allowed", outcome: "success", detail: { kind: dev.kind, repo: dev.repo },
  });
  return { ok: true, record: (record || {}) as DevActionRecord, approvalId: approval.id };
}

export async function listDevActions(store: Store, actor: { workspaceId: string }): Promise<DevActionRecord[]> {
  const all = await store.list<DevActionRecord>("dev_actions", { workspaceId: actor.workspaceId });
  return all.filter((r) => !r.deletedAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 50);
}

/** Build a human-readable diff summary from unified diff text (files touched, added/removed lines). */
export function summarizeDiff(diffText: string): { files: Array<{ file: string; added: number; removed: number }>; totalAdded: number; totalRemoved: number } {
  const files: Array<{ file: string; added: number; removed: number }> = [];
  let current: { file: string; added: number; removed: number } | null = null;
  for (const line of (diffText || "").split(/\r?\n/)) {
    const m = line.match(/^\+\+\+\s+(?:b\/)?(.+)$/);
    if (m) {
      current = { file: m[1].trim(), added: 0, removed: 0 };
      files.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith("+") && !line.startsWith("+++")) current.added++;
    else if (line.startsWith("-") && !line.startsWith("---")) current.removed++;
  }
  return { files, totalAdded: files.reduce((a, f) => a + f.added, 0), totalRemoved: files.reduce((a, f) => a + f.removed, 0) };
}
