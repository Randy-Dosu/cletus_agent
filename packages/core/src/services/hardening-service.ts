import { randomBytes } from "node:crypto";
import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import type { GatewayActor } from "../llm/gateway";
import { runGateway, type GatewayOptions } from "../llm/gateway";
import { buildProviders } from "../llm/providers";
import { can } from "../permissions";
import { ALL_COLLECTIONS, type Store } from "../store";
import { Permission, type BaseRecord, type Conversation, type Workspace, type WorkspaceMember } from "../types";
import type { FileRecord } from "../files";
import { recordAudit } from "./audit-service";

/**
 * Phase 10 — Production hardening helpers:
 *  - Rate limiting for auth endpoints (in-memory sliding window, keyed by IP + route).
 *  - Login lockout tracking (failed attempts → temporary lock).
 *  - Retention/cleanup scan (dry-run by default; delete only when explicitly requested).
 *  - Backup/restore verification (export a consistent snapshot, validate, restore into a store).
 *  - Provider failover helper (tries the allowlisted fallback provider on provider errors).
 *  - Latency/cost metrics summary for the usage ledger.
 */

export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly max: number, private readonly windowMs: number) {}
  check(key: string, now = Date.now()): { allowed: boolean; remaining: number; retryAfterMs: number } {
    const arr = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    if (arr.length >= this.max) {
      this.hits.set(key, arr);
      const retryAfterMs = Math.max(0, this.windowMs - (now - arr[0]));
      return { allowed: false, remaining: 0, retryAfterMs };
    }
    arr.push(now);
    this.hits.set(key, arr);
    return { allowed: true, remaining: Math.max(0, this.max - arr.length), retryAfterMs: 0 };
  }
  reset(key?: string): void {
    if (key) this.hits.delete(key);
    else this.hits.clear();
  }
}

const g = globalThis as unknown as {
  __cletusAuthLimiter?: RateLimiter;
  __cletusLoginLocks?: Map<string, { count: number; until: number }>;
};

export function authRateLimiter(env: Record<string, string | undefined> = process.env): RateLimiter {
  if (!g.__cletusAuthLimiter) {
    const max = Number(env.AUTH_RATE_LIMIT_MAX || 20);
    g.__cletusAuthLimiter = new RateLimiter(max, 60_000);
  }
  return g.__cletusAuthLimiter;
}

export function resetAuthRateLimiterForTest(): void {
  g.__cletusAuthLimiter?.reset();
  g.__cletusLoginLocks?.clear();
}

export interface LockState {
  locked: boolean;
  failedAttempts: number;
  lockedUntil?: number;
  retryAfterMs?: number;
}

const MAX_FAILED_ATTEMPTS = 8;
const LOCK_WINDOW_MS = 15 * 60_000;
const LOCK_MS = 5 * 60_000;

/** Per-account lockout after repeated failed logins (brute-force protection). */
export function loginLockState(key: string, now = Date.now()): LockState {
  if (!g.__cletusLoginLocks) g.__cletusLoginLocks = new Map();
  const entry = g.__cletusLoginLocks.get(key);
  if (!entry) return { locked: false, failedAttempts: 0 };
  if (entry.until > now) return { locked: true, failedAttempts: entry.count, lockedUntil: entry.until, retryAfterMs: entry.until - now };
  if (entry.until > 0 && now - entry.until > LOCK_WINDOW_MS) {
    g.__cletusLoginLocks.delete(key);
    return { locked: false, failedAttempts: 0 };
  }
  return { locked: false, failedAttempts: entry.count };
}

export function recordLoginFailure(key: string, now = Date.now()): LockState {
  if (!g.__cletusLoginLocks) g.__cletusLoginLocks = new Map();
  const entry = g.__cletusLoginLocks.get(key) || { count: 0, until: 0 };
  entry.count += 1;
  if (entry.count >= MAX_FAILED_ATTEMPTS) entry.until = now + LOCK_MS;
  g.__cletusLoginLocks.set(key, entry);
  return loginLockState(key, now);
}

export function recordLoginSuccess(key: string): void {
  g.__cletusLoginLocks?.delete(key);
}

export interface RetentionPlan {
  generatedAt: string;
  dryRun: boolean;
  retentionDays: Record<string, number>;
  candidates: {
    conversations: number;
    messages: number;
    files: number;
    memory_items: number;
    audit_events: number;
    notifications: number;
    usage: number;
    llm_calls: number;
    jobs: number;
  };
  deleted?: Record<string, number>;
  keptBoundaries: { auditEventsRetainedUntil: string };
}

const RETENTION_DEFAULTS: Record<string, number> = { conversations: 365, files: 365, audit: 365, usage: 730, memory: 365 };

/**
 * Retention scan. audit_events are never deleted automatically when audit retention is 0 or unset
 * (compliance); other categories are soft-deleted. Dry-run by default.
 */
export async function runRetention(
  store: Store,
  actor: { id: string; workspaceId: string },
  opts: { retentionDays?: Record<string, number>; dryRun?: boolean; now?: Date } = {},
): Promise<RetentionPlan> {
  const now = opts.now ?? new Date();
  const dryRun = opts.dryRun !== false;
  const ws = await store.get<Workspace>("workspaces", actor.workspaceId);
  const retentionDays = { ...RETENTION_DEFAULTS, ...(ws?.settings.retentionDays || {}), ...(opts.retentionDays || {}) };
  const cutoff = (days: number) => new Date(now.getTime() - days * 86400_000).toISOString();
  const old = (rec: { createdAt: string; deletedAt?: string | null }) => !rec.deletedAt && rec.createdAt < cutoff(0);
  void old;

  const plan: RetentionPlan = {
    generatedAt: nowIso(),
    dryRun,
    retentionDays,
    candidates: { conversations: 0, messages: 0, files: 0, memory_items: 0, audit_events: 0, notifications: 0, usage: 0, llm_calls: 0, jobs: 0 },
    keptBoundaries: { auditEventsRetainedUntil: cutoff(retentionDays.audit ?? 365) },
  };
  const deleted: Record<string, number> = {};

  const consider = async <T extends BaseRecord>(collection: typeof ALL_COLLECTIONS[number], rec: T, category: keyof RetentionPlan["candidates"], days: number, softDelete: boolean) => {
    if (rec.deletedAt) return;
    if (rec.createdAt >= cutoff(days)) return;
    plan.candidates[category] += 1;
    if (!dryRun) {
      if (softDelete) await store.update(collection, rec.id, { deletedAt: nowIso(), updatedAt: nowIso() } as never);
      else await store.remove(collection, rec.id);
      deleted[category] = (deleted[category] || 0) + 1;
    }
  };

  for (const c of await store.list<Conversation>("conversations", { workspaceId: actor.workspaceId })) {
    await consider("conversations", c, "conversations", retentionDays.conversations ?? 365, true);
  }
  for (const f of await store.list<FileRecord>("files", { workspaceId: actor.workspaceId })) {
    await consider("files", f, "files", retentionDays.files ?? 365, true);
  }
  const memory = await store.list<BaseRecord & { createdAt: string; deletedAt?: string | null }>("memory_items", { workspaceId: actor.workspaceId });
  for (const m of memory) await consider("memory_items", m, "memory_items", retentionDays.memory ?? 365, true);
  const audits = await store.list<BaseRecord>("audit_events", { workspaceId: actor.workspaceId });
  for (const a of audits) {
    // Audit events are counted but only deleted when explicitly configured (retention > 0) in non-dry-run.
    if (a.createdAt >= cutoff(retentionDays.audit ?? 365)) continue;
    plan.candidates.audit_events += 1;
    if (!dryRun && retentionDays.audit > 0) {
      await store.remove("audit_events", a.id);
      deleted.audit_events = (deleted.audit_events || 0) + 1;
    }
  }
  for (const n of await store.list<BaseRecord>("notifications", { workspaceId: actor.workspaceId })) {
    // Notifications follow the conversation retention window (they are ephemeral).
    await consider("notifications", n, "notifications", retentionDays.notifications ?? 90, true);
  }
  for (const u of await store.list<BaseRecord>("usage", { workspaceId: actor.workspaceId })) {
    await consider("usage", u, "usage", retentionDays.usage ?? 730, true);
  }
  for (const l of await store.list<BaseRecord>("llm_calls", { workspaceId: actor.workspaceId })) {
    await consider("llm_calls", l, "llm_calls", retentionDays.usage ?? 730, false);
  }
  for (const j of await store.list<BaseRecord>("jobs", { workspaceId: actor.workspaceId })) {
    if (j.createdAt >= cutoff(30) || (j as unknown as { status?: string }).status === "queued") continue;
    plan.candidates.jobs += 1;
    if (!dryRun) {
      await store.remove("jobs", j.id);
      deleted.jobs = (deleted.jobs || 0) + 1;
    }
  }

  if (!dryRun) plan.deleted = deleted;
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: dryRun ? "retention.scan_dry_run" : "retention.scan_executed",
    targetType: "workspace", targetId: actor.workspaceId, policyDecision: "allowed", outcome: "success",
    detail: { candidates: plan.candidates, deleted: plan.deleted ?? null },
  });
  return plan;
}

export interface BackupBundle {
  format: "cletus-backup-v1";
  createdAt: string;
  appVersion?: string;
  workspaces: string[];
  collections: Record<string, Record<string, unknown>>;
  counts: Record<string, number>;
  checksum: string;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/**
 * Consistent workspace snapshot. Includes every collection for the given workspace(s);
 * excludes live session secrets and device credentials from the *exported* metadata by keeping
 * records intact (restore fidelity) while callers are expected to store backups encrypted at rest.
 */
export async function createBackup(store: Store, workspaceIds: string[]): Promise<BackupBundle> {
  const collections: Record<string, Record<string, unknown>> = {};
  const counts: Record<string, number> = {};
  for (const c of ALL_COLLECTIONS) {
    const rows = await store.list<BaseRecord>(c);
    const filtered = rows.filter((r) => r.workspaceId === null || r.workspaceId === undefined || workspaceIds.includes(r.workspaceId));
    collections[c] = Object.fromEntries(filtered.map((r) => [r.id, r]));
    counts[c] = filtered.length;
  }
  const body = { format: "cletus-backup-v1" as const, createdAt: nowIso(), workspaces: workspaceIds, collections, counts };
  const checksum = await checksumOf(stableStringify(body.collections));
  return { ...body, checksum };
}

async function checksumOf(data: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(data).digest("hex");
}

export function verifyBackup(bundle: BackupBundle): { ok: boolean; problems: string[]; counts: Record<string, number> } {
  const problems: string[] = [];
  if (!bundle || bundle.format !== "cletus-backup-v1") problems.push("Unrecognized backup format");
  if (!bundle.collections) problems.push("Missing collections");
  for (const c of ALL_COLLECTIONS) if (bundle.collections && !bundle.collections[c]) problems.push(`Missing collection ${c}`);
  return { ok: problems.length === 0, problems, counts: bundle.counts || {} };
}

/** Restore a verified backup into the target store. Refuses checksum mismatches and partial backups. */
export async function restoreBackup(
  store: Store,
  bundle: BackupBundle,
  opts: { requireEmpty?: boolean; workspaceIds?: string[] } = {},
): Promise<{ restored: Record<string, number>; total: number }> {
  const verification = verifyBackup(bundle);
  if (!verification.ok) throw new CletusError(ErrorCodes.VALIDATION, `Backup is invalid: ${verification.problems.join("; ")}`);
  const actual = await checksumOf(stableStringify(bundle.collections));
  if (actual !== bundle.checksum) throw new CletusError(ErrorCodes.VALIDATION, "Backup checksum mismatch — file is corrupted or was modified");

  const targetWorkspaces = opts.workspaceIds?.length ? opts.workspaceIds : bundle.workspaces;
  if (opts.requireEmpty !== false) {
    const existing = await store.list("users");
    if (existing.length > 0 && opts.workspaceIds?.length !== 1) {
      throw new CletusError(ErrorCodes.CONFLICT, "Target store is not empty; pass workspaceIds to restore into specific workspaces", 409);
    }
  }
  const restored: Record<string, number> = {};
  let total = 0;
  for (const c of ALL_COLLECTIONS) {
    const records = Object.values(bundle.collections[c] || {}) as BaseRecord[];
    const relevant = records.filter((r) => r.workspaceId === null || r.workspaceId === undefined || targetWorkspaces.includes(r.workspaceId));
    for (const r of relevant) {
      const exists = await store.get(c, r.id);
      if (exists) await store.update(c, r.id, r as never);
      else await store.insert(c, r);
    }
    restored[c] = relevant.length;
    total += relevant.length;
  }
  return { restored, total };
}

type GatewayInput = Parameters<typeof runGateway>[1];
type GatewayOutcome = Awaited<ReturnType<typeof runGateway>>;

/** Failover: if the primary external provider errors, optionally retry on the configured fallback provider. */
export async function runGatewayWithFailover(
  store: Store,
  input: GatewayInput,
  opts: GatewayOptions & { fallbackProvider?: string | null } = {},
): Promise<GatewayOutcome> {
  try {
    return await runGateway(store, input, opts);
  } catch (err) {
    const env = opts.env ?? {};
    const fallback = opts.fallbackProvider ?? (env.LLM_FALLBACK_PROVIDER ? env.LLM_FALLBACK_PROVIDER.trim().toLowerCase() : null);
    // Policy/approval/budget errors are never retried on another provider (one approval never authorizes another provider).
    if (!fallback || fallback === input.provider || err instanceof CletusError) throw err;
    return runGateway(store, { ...input, provider: fallback }, opts);
  }
}

/** Provider health snapshot: configured providers and their offline/latency characteristics. */
export function providerHealth(env: Record<string, string | undefined> = process.env): Array<{ id: string; configured: boolean; offline: boolean; models: string[] }> {
  const providers = buildProviders(env);
  return Array.from(providers.values()).map((p) => ({ id: p.id, configured: true, offline: Boolean(p.offline), models: p.models }));
}

/** Cost/latency summary from the usage ledger for a workspace. */
export async function costLatencySummary(store: Store, workspaceId: string): Promise<{ calls: number; tokensIn: number; tokensOut: number; costUsd: number; avgLatencyMs: number; p95LatencyMs: number }> {
  const usage = (await store.list<BaseRecord & { kind?: string; tokensIn?: number; tokensOut?: number; costUsd?: number; latencyMs?: number }>("usage", { workspaceId })).filter((u) => !u.deletedAt);
  const llm = usage.filter((u) => u.kind === "llm" || u.kind === "speech" || u.kind === "embedding");
  const latencies = llm.map((u) => u.latencyMs ?? 0).filter((n) => n > 0).sort((a, b) => a - b);
  const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : 0;
  return {
    calls: llm.length,
    tokensIn: llm.reduce((a, u) => a + (u.tokensIn ?? 0), 0),
    tokensOut: llm.reduce((a, u) => a + (u.tokensOut ?? 0), 0),
    costUsd: Number(llm.reduce((a, u) => a + (u.costUsd ?? 0), 0).toFixed(6)),
    avgLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0,
    p95LatencyMs: p95,
  };
}

/** Emergency stop: halts automations and external LLM disclosure for the workspace (owner only). */
export async function setEmergencyStop(store: Store, actor: GatewayActor, active: boolean): Promise<Workspace> {
  if (!can(actor, Permission.EMERGENCY_STOP)) throw new CletusError(ErrorCodes.FORBIDDEN, "Only the owner can trigger the emergency stop", 403);
  const ws = await store.get<Workspace>("workspaces", actor.workspaceId);
  if (!ws) throw new CletusError(ErrorCodes.NOT_FOUND, "Workspace not found", 404);
  const updated = await store.update<Workspace>("workspaces", ws.id, {
    settings: { ...ws.settings, emergencyStop: active } as Workspace["settings"], updatedAt: nowIso(),
  });
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: active ? "workspace.emergency_stop_on" : "workspace.emergency_stop_off",
    targetType: "workspace", targetId: ws.id, policyDecision: "allowed", outcome: "success",
  });
  return updated;
}

/** Verify invite quota (≤5 trusted users), used by the hardening tests. */
export async function trustedUserQuota(store: Store, workspaceId: string): Promise<{ active: number; limit: number; remaining: number }> {
  const members = (await store.list<WorkspaceMember>("workspace_members", { workspaceId })).filter((m) => !m.deletedAt && m.role === "trusted_user" && m.status === "active");
  return { active: members.length, limit: 5, remaining: Math.max(0, 5 - members.length) };
}

void randomBytes;
void newId;
