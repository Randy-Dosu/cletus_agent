import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import { can } from "../permissions";
import type { Store } from "../store";
import type { GatewayActor } from "../llm/gateway";
import {
  Permission,
  type AuditEvent,
  type BaseRecord,
  type Device,
  type Integration,
  type Job,
  type LlmCallRecord,
  type Task,
} from "../types";
import { recordAudit } from "./audit-service";

/**
 * Phase 11 — Operations and continuous improvement.
 *  - Operations snapshot: queue health, provider errors, spend, agent connectivity, task completion,
 *    approval backlog — computed from existing collections without logging raw sensitive content.
 *  - Anomaly review: unusual tool/agent/external actions surfaced from audit events.
 *  - Change-control registry: policy/classification/retention/provider/tenant changes require an ADR reference.
 *  - Metric definitions + release notes.
 */

export interface OperationsSnapshot {
  generatedAt: string;
  workspaceId: string;
  queue: { queued: number; running: number; failed: number; done: number; oldestQueuedAt: string | null; failureRate: number };
  providers: Array<{ provider: string; calls: number; deniedPolicy: number; blockedSecret: number; errors: number; avgLatencyMs: number | null; lastCallAt: string | null }>;
  spend: { monthlyBudgetUsd: number; spentUsd: number; utilisationPct: number; budgetState: "ok" | "warn" | "exhausted" };
  tasks: { total: number; completed: number; failed: number; awaitingApproval: number; running: number; paused: number; completionRate: number };
  approvals: { pending: number; oldestPendingAt: string | null; expired: number };
  agents: { devices: number; activeDevices: number; staleDevices: number; integrationsConnected: number; integrationsErrored: number };
  alerts: Array<{ level: "info" | "warn" | "critical"; code: string; message: string }>;
}

const STALE_DEVICE_MS = 30 * 60_000;

export async function buildOperationsSnapshot(
  store: Store,
  actor: { id: string; workspaceId: string },
  opts: { now?: Date } = {},
): Promise<OperationsSnapshot> {
  const now = opts.now ?? new Date();
  const ws = await store.get<import("../types").Workspace>("workspaces", actor.workspaceId);
  const workspaceId = actor.workspaceId;
  const alerts: OperationsSnapshot["alerts"] = [];

  const jobs = (await store.list<Job>("jobs", { workspaceId })).filter((j) => !j.deletedAt);
  const queued = jobs.filter((j) => j.status === "queued");
  const finishedOrFailed = jobs.filter((j) => j.status === "done" || j.status === "failed");
  const failedJobs = jobs.filter((j) => j.status === "failed");
  const oldestQueuedAt = queued.length ? queued.map((j) => j.runAt).sort()[0] : null;
  if (queued.length > 50) alerts.push({ level: "warn", code: "queue_depth", message: `${queued.length} jobs queued — worker tick may be stalled.` });
  if (failedJobs.length > 0 && failedJobs.length / Math.max(1, finishedOrFailed.length) > 0.2) {
    alerts.push({ level: "warn", code: "job_failure_rate", message: `Job failure rate is ${(100 * failedJobs.length / Math.max(1, finishedOrFailed.length)).toFixed(0)}%.` });
  }

  // Providers from llm_calls (metadata only — never message content) + usage latency.
  const llmCalls = (await store.list<LlmCallRecord>("llm_calls", { workspaceId })).filter((c) => !c.deletedAt);
  const usage = (await store.list<BaseRecord & { kind?: string; provider?: string; latencyMs?: number; costUsd?: number }>("usage", { workspaceId })).filter((u) => !u.deletedAt);
  const providerIds = Array.from(new Set([...llmCalls.map((c) => c.provider), ...usage.map((u) => u.provider || "offline")]));
  const providers = providerIds.map((provider) => {
    const calls = llmCalls.filter((c) => c.provider === provider);
    const latencies = usage.filter((u) => (u.provider || "offline") === provider && (u.latencyMs ?? 0) > 0).map((u) => u.latencyMs as number);
    return {
      provider,
      calls: calls.length,
      deniedPolicy: calls.filter((c) => c.decision === "denied_policy").length,
      blockedSecret: calls.filter((c) => c.decision === "blocked_secret").length,
      errors: calls.filter((c) => c.decision === "error").length,
      avgLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
      lastCallAt: calls.length ? calls.map((c) => c.createdAt).sort().slice(-1)[0] : null,
    };
  });
  for (const p of providers) {
    if (p.calls >= 5 && p.errors / p.calls > 0.25) alerts.push({ level: "warn", code: "provider_errors", message: `Provider ${p.provider} error rate ${(100 * p.errors / p.calls).toFixed(0)}%.` });
  }

  const spentUsd = Number(usage.filter((u) => u.kind === "llm" || u.kind === "speech" || u.kind === "embedding").reduce((a, u) => a + (u.costUsd ?? 0), 0).toFixed(6));
  const monthlyBudgetUsd = ws?.settings.monthlyBudgetUsd ?? 10;
  const utilisationPct = monthlyBudgetUsd > 0 ? Math.min(999, Math.round((spentUsd / monthlyBudgetUsd) * 100)) : 0;
  const budgetState = utilisationPct >= 100 ? "exhausted" : utilisationPct >= 70 ? "warn" : "ok";
  if (budgetState === "exhausted") alerts.push({ level: "critical", code: "budget_exhausted", message: "Monthly LLM budget is exhausted — external calls are hard-stopped." });
  else if (budgetState === "warn") alerts.push({ level: "warn", code: "budget_warning", message: `Budget at ${utilisationPct}% of the monthly ceiling.` });
  if (ws?.settings.emergencyStop) alerts.push({ level: "critical", code: "emergency_stop_active", message: "Emergency stop is ACTIVE — LLM disclosure and automations are halted." });

  const tasks = (await store.list<Task>("tasks", { workspaceId })).filter((t) => !t.deletedAt);
  const completed = tasks.filter((t) => t.status === "completed").length;
  const failed = tasks.filter((t) => t.status === "failed").length;
  const awaitingApproval = tasks.filter((t) => t.status === "awaiting_approval").length;
  const running = tasks.filter((t) => t.status === "running").length;
  const paused = tasks.filter((t) => t.status === "paused").length;
  if (awaitingApproval > 10) alerts.push({ level: "warn", code: "approval_backlog", message: `${awaitingApproval} tasks are waiting for approval.` });

  const approvals = (await store.list<import("../types").Approval>("approvals", { workspaceId })).filter((a) => !a.deletedAt);
  const pendingApprovals = approvals.filter((a) => a.status === "pending");
  const oldestPendingAt = pendingApprovals.length ? pendingApprovals.map((a) => a.createdAt).sort()[0] : null;
  const expired = approvals.filter((a) => a.status === "expired").length;
  if (pendingApprovals.length > 10) alerts.push({ level: "warn", code: "approval_backlog", message: `${pendingApprovals.length} approvals are pending review.` });

  const devices = (await store.list<Device>("devices", { workspaceId })).filter((d) => !d.deletedAt);
  const activeDevices = devices.filter((d) => d.status === "active").length;
  const staleDevices = devices.filter((d) => d.status === "active" && (!d.lastSeenAt || now.getTime() - Date.parse(d.lastSeenAt) > STALE_DEVICE_MS)).length;
  if (staleDevices > 0) alerts.push({ level: "info", code: "agent_offline", message: `${staleDevices} device(s) have not sent a heartbeat in the last 30 minutes.` });
  const integrations = (await store.list<Integration>("integrations", { workspaceId })).filter((i) => !i.deletedAt);
  const integrationsConnected = integrations.filter((i) => i.status === "connected").length;
  const integrationsErrored = integrations.filter((i) => i.status === "error").length;
  if (integrationsErrored > 0) alerts.push({ level: "warn", code: "integration_error", message: `${integrationsErrored} integration(s) report token/refresh errors — reconnect them.` });

  const activePervasive = llmCalls.filter((c) => c.decision === "blocked_secret").length;
  if (activePervasive > 0) alerts.push({ level: "info", code: "secret_blocks", message: `${activePervasive} restricted-secret disclosure attempt(s) were blocked (expected behaviour).` });

  return {
    generatedAt: nowIso(),
    workspaceId,
    queue: {
      queued: queued.length, running: jobs.filter((j) => j.status === "running").length, failed: failedJobs.length, done: jobs.filter((j) => j.status === "done").length,
      oldestQueuedAt, failureRate: finishedOrFailed.length ? Number((failedJobs.length / finishedOrFailed.length).toFixed(3)) : 0,
    },
    providers,
    spend: { monthlyBudgetUsd, spentUsd, utilisationPct: Math.min(100, utilisationPct), budgetState },
    tasks: {
      total: tasks.length, completed, failed, awaitingApproval, running, paused,
      completionRate: tasks.length ? Number((completed / tasks.length).toFixed(3)) : 0,
    },
    approvals: { pending: pendingApprovals.length, oldestPendingAt, expired },
    agents: { devices: devices.length, activeDevices, staleDevices, integrationsConnected, integrationsErrored },
    alerts,
  };
}

/** Unusual tool/agent/external actions for periodic security review (from audit metadata). */
export async function listAnomalousActions(
  store: Store,
  actor: { workspaceId: string },
  opts: { sinceDays?: number } = {},
): Promise<Array<{ id: string; action: string; actorId: string | null; outcome: string; policyDecision: string | null; createdAt: string; detail: Record<string, unknown> | null }>> {
  const since = new Date(Date.now() - (opts.sinceDays ?? 7) * 86400_000).toISOString();
  const events = (await store.list<AuditEvent>("audit_events", { workspaceId: actor.workspaceId })).filter((e) => e.createdAt >= since);
  const interesting = events.filter((e) =>
    /denied|blocked|failed|refused|emergency|external_action|dev\.action|agent\.delegation|tool\.denied|ssrf|secret/i.test(
      `${e.action} ${e.policyDecision ?? ""} ${e.outcome}`,
    ),
  );
  return interesting
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 100)
    .map((e) => ({ id: e.id, action: e.action, actorId: e.actorId ?? null, outcome: e.outcome, policyDecision: e.policyDecision ?? null, createdAt: e.createdAt, detail: (e.detail as Record<string, unknown> | null) ?? null }));
}

export interface ChangeControlRecord extends BaseRecord {
  changeType: "classification" | "llm_policy" | "retention" | "provider_allowlist" | "approval_matrix" | "agent_privileges" | "tenant_boundary" | "other";
  summary: string;
  adrReference: string;
  approvedBy: string;
  effectiveAt: string;
}

const HIGH_RISK_CHANGE_TYPES = new Set(["classification", "llm_policy", "retention", "provider_allowlist", "approval_matrix", "agent_privileges", "tenant_boundary"]);

/**
 * Change control: policy/classification/retention/provider/approval/agent-privilege/tenant changes must
 * reference an ADR and be recorded. Non-high-risk ("other") changes are recorded without an ADR.
 */
export async function recordChange(
  store: Store,
  actor: GatewayActor,
  input: { changeType: ChangeControlRecord["changeType"]; summary: string; adrReference?: string; effectiveAt?: string },
): Promise<ChangeControlRecord> {
  if (!can(actor, Permission.SETTINGS_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Only the owner can record change-control entries", 403);
  if (!input.summary?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "A summary is required");
  const needsAdr = HIGH_RISK_CHANGE_TYPES.has(input.changeType);
  if (needsAdr && !input.adrReference?.trim()) {
    throw new CletusError(ErrorCodes.VALIDATION, `Change type "${input.changeType}" requires an ADR reference (see docs/adr/)`, 400);
  }
  const ts = nowIso();
  const record: ChangeControlRecord = {
    id: newId("chg"), workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null,
    changeType: input.changeType, summary: input.summary.trim().slice(0, 1000), adrReference: input.adrReference?.trim() || "n/a",
    approvedBy: actor.id, effectiveAt: input.effectiveAt || ts,
  };
  await store.insert("change_records", record);
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: "change_control.recorded", targetType: "change_record", targetId: record.id,
    policyDecision: "allowed", outcome: "success", detail: { changeType: record.changeType, adrReference: record.adrReference },
  });
  return record;
}

export async function listChangeRecords(store: Store, actor: { workspaceId: string }): Promise<ChangeControlRecord[]> {
  const all = await store.list<ChangeControlRecord>("change_records", { workspaceId: actor.workspaceId });
  return all.filter((r) => !r.deletedAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** Success metric definitions (from PHASE_11_OPERATIONS.md) with the formula used by the snapshot. */
export const SUCCESS_METRICS: Array<{ id: string; label: string; formula: string }> = [
  { id: "task_success_verified", label: "Task success verified", formula: "completed tasks / total tasks (only status=completed counts; failed verification is never reported as success)" },
  { id: "approval_clarity", label: "Approval clarity", formula: "share of approvals decided without expiry (approved+rejected / all decided)" },
  { id: "privacy_policy_enforcement", label: "Privacy policy enforcement", formula: "gateway decisions: auto_allowed | approval_required | denied_policy | blocked_secret (100% of external calls)" },
  { id: "crash_error_rate", label: "Crash / error rate", formula: "failed jobs / finished jobs + unhandled API errors" },
  { id: "recovery_time", label: "Recovery time", formula: "time from interruption detected to recovered workflow/task (recoverInterruptedWork)" },
  { id: "cost_per_active_user", label: "Cost per active user", formula: "monthly spend / active users in the workspace" },
  { id: "unauthorized_actions_blocked", label: "Unauthorized action attempts blocked", formula: "audit events with outcome=denied or policyDecision=blocked" },
];
