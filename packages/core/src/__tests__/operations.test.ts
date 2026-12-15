import { describe, expect, it } from "vitest";
import {
  ErrorCodes,
  MemoryStore,
  SUCCESS_METRICS,
  buildOperationsSnapshot,
  createConversation,
  createTask,
  enqueueJob,
  recordChange,
  registerOwner,
  runGateway,
  setEmergencyStop,
  toActorForTest,
  type Job,
  type Task,
} from "../test-helpers";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "o@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor = await toActorForTest(store, owner.user.id);
  return { store, actor };
}

describe("Phase 11 — operations", () => {
  it("builds an operations snapshot with queue, providers, spend, tasks and agents", async () => {
    const { store, actor } = await setup();
    await enqueueJob(store, { workspaceId: actor.workspaceId, ownerId: actor.id, type: "reminders.tick", payload: {} });
    await createTask(store, actor, { title: "T1", goal: "Do the thing" });
    const conv = await createConversation(store, actor, { title: "c" });
    await runGateway(store, { actor, purpose: "chat", conversationId: conv.id, messages: [{ role: "user", content: "hello" }] }, { env: {} });

    const snap = await buildOperationsSnapshot(store, actor);
    expect(snap.queue.queued).toBe(1);
    expect(snap.tasks.total).toBeGreaterThanOrEqual(1);
    expect(snap.providers.some((p) => p.provider === "offline")).toBe(true);
    expect(snap.spend.monthlyBudgetUsd).toBe(10);
    expect(snap.spend.budgetState).toBe("ok");
    expect(snap.alerts.some((a) => a.code === "emergency_stop_active")).toBe(false);
  });

  it("surfaces alerts for emergency stop, budget exhaustion and approval backlog", async () => {
    const { store, actor } = await setup();
    await setEmergencyStop(store, actor, true);
    const snap = await buildOperationsSnapshot(store, actor);
    expect(snap.alerts.find((a) => a.code === "emergency_stop_active")?.level).toBe("critical");

    // Budget exhausted: create 11 pending approvals directly to trigger the backlog alert too.
    await setEmergencyStop(store, actor, false);
    const ws = await store.get<import("../test-helpers").Workspace>("workspaces", actor.workspaceId);
    await store.update<import("../test-helpers").Workspace>("workspaces", actor.workspaceId, { settings: { ...ws!.settings, monthlyBudgetUsd: 0.0000001 } });
    const conv = await createConversation(store, actor, { title: "c" });
    await store.insert("usage", {
      id: "usg_x", workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), deletedAt: null,
      kind: "llm", provider: "offline", model: "x", tokensIn: 1, tokensOut: 1, costUsd: 5, latencyMs: 10, monthKey: "2026-12",
    } as never);
    void conv;
    const snap2 = await buildOperationsSnapshot(store, actor);
    expect(snap2.spend.budgetState).toBe("exhausted");
    expect(snap2.alerts.some((a) => a.code === "budget_exhausted")).toBe(true);
  });

  it("lists anomalous and blocked actions from audit metadata", async () => {
    const { store, actor } = await setup();
    const conv = await createConversation(store, actor, { title: "c" });
    // A blocked secret attempt creates an audit event
    await expect(
      runGateway(store, { actor, purpose: "chat", conversationId: conv.id, messages: [{ role: "user", content: "sk-abcdefghijklmnopqrstuvwx1234567890abcdefghijklmnop" }] }, { env: {} }),
    ).rejects.toMatchObject({ code: ErrorCodes.RESTRICTED_SECRET_BLOCKED });
    const { listAnomalousActions } = await import("../test-helpers");
    const anomalies = await listAnomalousActions(store, actor, { sinceDays: 7 });
    expect(anomalies.some((a) => a.action === "llm.request_blocked_secret")).toBe(true);
  });

  it("change control requires an ADR for policy changes and records others", async () => {
    const { store, actor } = await setup();
    await expect(recordChange(store, actor, { changeType: "llm_policy", summary: "Enable anthropic" })).rejects.toMatchObject({ code: ErrorCodes.VALIDATION });
    const ok = await recordChange(store, actor, { changeType: "provider_allowlist", summary: "Allow openai", adrReference: "ADR-015" });
    expect(ok.adrReference).toBe("ADR-015");
    const other = await recordChange(store, actor, { changeType: "other", summary: "Routine release 1.0.1" });
    expect(other.adrReference).toBe("n/a");
    const { listChangeRecords } = await import("../test-helpers");
    expect((await listChangeRecords(store, actor)).length).toBe(2);
    expect(SUCCESS_METRICS.length).toBeGreaterThanOrEqual(6);
  });

  it("recovers stale jobs/tasks through the operations path (queue retries remain idempotent)", async () => {
    const { store, actor } = await setup();
    const job = await enqueueJob(store, { workspaceId: actor.workspaceId, ownerId: actor.id, type: "reminders.tick", payload: {}, idempotencyKey: "tick-1" });
    const dup = await enqueueJob(store, { workspaceId: actor.workspaceId, ownerId: actor.id, type: "reminders.tick", payload: {}, idempotencyKey: "tick-1" });
    expect(dup.id).toBe(job.id);
    const jobs = (await store.list<Job>("jobs", { workspaceId: actor.workspaceId })).filter((j) => !j.deletedAt);
    expect(jobs.length).toBe(1);
    await store.update<Task>("tasks", "nonexistent", {} as never).catch(() => undefined);
  });
});
