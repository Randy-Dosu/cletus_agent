import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import { intersectScopes } from "../permissions";
import type { Store } from "../store";
import { OWNER_ONLY_PERMISSIONS, Permission, type BaseRecord, type Role } from "../types";

/**
 * Phase 9 — Specialized agent registry and delegation.
 *
 * An agent is a scoped worker record. It is never an authority:
 *  - Effective scopes = parent actor scopes ∩ agent scopes ∩ (never owner-only).
 *  - Agent records cannot grant a scope the parent does not hold.
 *  - High-impact (external write / L3+) actions stay gated behind approvals in the parent's name.
 */

export interface AgentDefinition {
  role: string;
  label: string;
  description: string;
  /** Default capability scopes the agent may use at most. Intersected with the delegating actor's scopes. */
  defaultScopes: string[];
  /** Task keywords used for routing (deterministic routing; no external model needed). */
  routingKeywords: string[];
  /** Risk ceiling for autonomous steps: L2 = local write, L3 = requires approval. */
  maxAutonomousRisk: "L0" | "L1" | "L2";
}

export const AGENT_ROLES: AgentDefinition[] = [
  { role: "secretary", label: "Secretary", description: "Reminders, calendar, drafts, briefings.", defaultScopes: [Permission.TASKS_READ, Permission.TASKS_WRITE, Permission.CALENDAR_READ, Permission.MEMORY_READ], routingKeywords: ["remind", "schedule", "calendar", "meeting", "brief", "recordatorio", "agenda"], maxAutonomousRisk: "L2" },
  { role: "planner", label: "Planner", description: "Decomposes goals into plans and checkpoints.", defaultScopes: [Permission.TASKS_READ, Permission.TASKS_WRITE, Permission.PROJECTS_READ], routingKeywords: ["plan", "roadmap", "organize", "decompose", "planificar"], maxAutonomousRisk: "L2" },
  { role: "reasoning", label: "Reasoning partner", description: "Compares options, states assumptions and uncertainty.", defaultScopes: [Permission.TASKS_READ, Permission.MEMORY_READ], routingKeywords: ["compare", "options", "decision", "trade-off", "analiza", "decide"], maxAutonomousRisk: "L2" },
  { role: "research", label: "Research", description: "Fetches approved pages with citations and source timestamps.", defaultScopes: [Permission.RESEARCH, Permission.MEMORY_READ], routingKeywords: ["research", "source", "cite", "web", "investigar"], maxAutonomousRisk: "L2" },
  { role: "document", label: "Document", description: "Reads, summarizes and drafts documents.", defaultScopes: [Permission.FILES_READ, Permission.FILES_WRITE], routingKeywords: ["document", "summarize", "draft", "pdf", "docx", "resume"], maxAutonomousRisk: "L2" },
  { role: "file_knowledge", label: "File & knowledge", description: "Retrieves authorized file content with citations.", defaultScopes: [Permission.FILES_READ, Permission.MEMORY_READ], routingKeywords: ["file", "find", "knowledge", "search", "buscar"], maxAutonomousRisk: "L2" },
  { role: "desktop_operator", label: "Desktop operator", description: "Requests scoped operations from the local Windows agent.", defaultScopes: [Permission.DEVICES_MANAGE], routingKeywords: ["desktop", "windows", "agent", "pc", "launch"], maxAutonomousRisk: "L2" },
  { role: "developer", label: "Developer", description: "Code edits and tests in approved workspaces; push/deploy require approval.", defaultScopes: [Permission.FILES_READ, Permission.FILES_WRITE, Permission.FILES_READ, Permission.TASKS_READ], routingKeywords: ["code", "test", "bug", "refactor", "develop", "deploy", "push"], maxAutonomousRisk: "L2" },
  { role: "communication", label: "Communication", description: "Drafts and, after approval, sends via approved connectors.", defaultScopes: [Permission.EMAIL_READ, Permission.EMAIL_WRITE, Permission.GITHUB_WRITE, Permission.CALENDAR_WRITE], routingKeywords: ["email", "send", "reply", "comment", "post", "correo"], maxAutonomousRisk: "L2" },
  { role: "audio", label: "Audio", description: "Transcription, synthesis, summaries and authorized voice use.", defaultScopes: [Permission.VOICE_USE], routingKeywords: ["voice", "transcribe", "speak", "audio", "voz"], maxAutonomousRisk: "L2" },
  { role: "integration", label: "Integration", description: "Connector read workflows; writes stay approval-gated.", defaultScopes: [Permission.CALENDAR_READ, Permission.EMAIL_READ, Permission.GITHUB_READ, Permission.DRIVE_READ], routingKeywords: ["integration", "connector", "drive", "github", "gmail"], maxAutonomousRisk: "L2" },
  { role: "memory_curator", label: "Memory curator", description: "Proposes and deduplicates user-controlled memories.", defaultScopes: [Permission.MEMORY_READ, Permission.MEMORY_WRITE], routingKeywords: ["remember", "memory", "preference", "recuerda"], maxAutonomousRisk: "L2" },
];

export function getAgentRole(role: string): AgentDefinition {
  const def = AGENT_ROLES.find((a) => a.role === role);
  if (!def) throw new CletusError(ErrorCodes.VALIDATION, `Unknown agent role: ${role}`, 404);
  return def;
}

export interface AgentRecord extends BaseRecord {
  name: string;
  role: string;
  /** Scopes requested for this agent (never includes owner-only scopes; intersected at delegation). */
  scopes: string[];
  status: "active" | "disabled";
  createdBy: string;
  lastRunAt?: string | null;
}

export interface AgentDelegation {
  agentId: string;
  role: string;
  parentScopes: string[];
  effectiveScopes: string[];
  deniedScopes: string[];
}

/**
 * Compute the effective scopes for delegating work from a parent actor to an agent.
 * Agents can never expand permissions: result = parent ∩ agent, minus owner-only.
 */
export function delegateScopes(parentScopes: string[], agentScopes: string[]): { effective: string[]; denied: string[] } {
  const effective = intersectScopes(parentScopes, agentScopes);
  const effectiveSet = new Set(effective);
  const denied = agentScopes.filter((s) => !effectiveSet.has(s));
  // Owner-only scopes are always denied to agents, even if present in both lists.
  const ownerOnlyDenied = Array.from(OWNER_ONLY_PERMISSIONS).filter((s) => effectiveSet.has(s));
  for (const s of ownerOnlyDenied) effectiveSet.delete(s);
  return { effective: Array.from(effectiveSet), denied: Array.from(new Set([...denied, ...ownerOnlyDenied])) };
}

export async function registerAgent(
  store: Store,
  actor: { id: string; workspaceId: string; role: Role; permissions: string[]; status?: string },
  input: { name: string; role: string; scopes?: string[] },
): Promise<AgentRecord> {
  if (!input.name?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Agent name is required");
  const def = getAgentRole(input.role);
  const existing = (await store.list<AgentRecord>("agents", { workspaceId: actor.workspaceId, role: input.role })).filter((a) => !a.deletedAt && a.status === "active");
  if (existing.length >= 8) throw new CletusError(ErrorCodes.QUOTA_EXCEEDED, "Agent limit reached for this workspace", 409);
  const requested = input.scopes?.length ? input.scopes : def.defaultScopes;
  // Store requested scopes minus owner-only. Enforcement happens at delegation time against the parent.
  const scopes = requested.filter((s) => !OWNER_ONLY_PERMISSIONS.has(s));
  const ts = nowIso();
  const agent: AgentRecord = {
    id: newId("agt"), workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null,
    name: input.name.trim().slice(0, 80), role: def.role, scopes, status: "active", createdBy: actor.id, lastRunAt: null,
  };
  await store.insert("agents", agent);
  return agent;
}

export async function listAgents(store: Store, actor: { workspaceId: string; role: Role }): Promise<AgentRecord[]> {
  const all = await store.list<AgentRecord>("agents", { workspaceId: actor.workspaceId });
  return all.filter((a) => !a.deletedAt);
}

export async function updateAgent(
  store: Store,
  actor: { id: string; workspaceId: string; role: Role },
  agentId: string,
  patch: { status?: "active" | "disabled"; scopes?: string[]; name?: string },
): Promise<AgentRecord> {
  const agent = await store.get<AgentRecord>("agents", agentId);
  if (!agent || agent.deletedAt || agent.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Agent not found", 404);
  const next: Partial<AgentRecord> = { updatedAt: nowIso() };
  if (patch.status) next.status = patch.status;
  if (patch.name) next.name = patch.name.slice(0, 80);
  if (patch.scopes) next.scopes = patch.scopes.filter((s) => !OWNER_ONLY_PERMISSIONS.has(s));
  return store.update<AgentRecord>("agents", agentId, next);
}

/**
 * Deterministic task routing: pick the best-matching agent role for a goal.
 * Returns the role and a score so the caller can show why.
 */
export function routeTaskToAgent(goal: string): { role: string; label: string; score: number; candidates: Array<{ role: string; score: number }> } {
  const text = (goal || "").toLowerCase();
  const scored = AGENT_ROLES.map((a) => {
    let score = 0;
    for (const kw of a.routingKeywords) if (text.includes(kw)) score += 1;
    return { role: a.role, score };
  }).sort((a, b) => b.score - a.score);
  const top = scored[0];
  const role = top.score > 0 ? top.role : "planner";
  return { role, label: getAgentRole(role).label, score: top.score > 0 ? top.score : 0, candidates: scored.filter((c) => c.score > 0).slice(0, 4) };
}

/** Build the delegation context for running a task as an agent (scopes are always intersected). */
export async function buildDelegation(
  store: Store,
  parent: { id: string; workspaceId: string; role: Role; permissions: string[] },
  agentId: string,
): Promise<AgentDelegation> {
  const agent = await store.get<AgentRecord>("agents", agentId);
  if (!agent || agent.deletedAt || agent.workspaceId !== parent.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Agent not found", 404);
  if (agent.status !== "active") throw new CletusError(ErrorCodes.FORBIDDEN, "Agent is disabled", 403);
  const parentScopes = parent.role === "owner" ? [...Object.values(Permission)] : parent.permissions;
  const { effective, denied } = delegateScopes(parentScopes, agent.scopes);
  return { agentId: agent.id, role: agent.role, parentScopes, effectiveScopes: effective, deniedScopes: denied };
}
