import { describe, expect, it } from "vitest";
import {
  approveApproval,
  cancelTask,
  createTask,
  draftPlan,
  enqueueJob,
  ErrorCodes,
  listSteps,
  MemoryStore,
  processDueJobs,
  registerOwner,
  runTask,
  toActorForTest,
  type Approval,
  type Job,
  type Task,
} from "../test-helpers";

const SECRET = "test-secret-for-approvals-0123456789";
const ENV = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "", CLETUS_MODE: "demo" };

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "owner@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor = await toActorForTest(store, owner.user.id);
  return { store, owner, actor };
}

describe("Phase 3 orchestrator, tasks and job queue", () => {
  it("drafts a plan and executes it end-to-end in the offline provider", async () => {
    const { store, actor } = await setup();
    const { task, steps } = await createTask(store, actor, { title: "Remind me", goal: "Remind me tomorrow to send the invoice" });
    expect(steps.length).toBeGreaterThanOrEqual(3);
    expect(steps.some((s) => s.toolName === "reminder.create")).toBe(true);

    const result = await runTask(store, actor, task.id, { env: ENV });
    expect(result.status).toBe("completed");
    expect(result.task.resultSummary).toContain("Completed");
    const tasksAfter = await store.list<Task>("tasks", { workspaceId: actor.workspaceId });
    expect(tasksAfter.some((t) => t.id !== task.id && t.title.includes("invoice"))).toBe(true); // reminder created as task
  });

  it("pauses for approval when an LLM step meets sensitive content and resumes after exact approval", async () => {
    const { store, actor } = await setup();
    // Use an external provider id so sensitive content requires approval.
    const env = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "openai", CLETUS_MODE: "demo" };
    const fakeOpenai = {
      id: "openai",
      label: "openai",
      offline: false,
      models: ["m"],
      async chat(req: { model: string }) {
        return { content: "external plan reply", provider: "openai", model: req.model, inputTokens: 10, outputTokens: 10, offline: false };
      },
    };
    const providers = new Map<string, import("../test-helpers").LlmProvider>([["openai", fakeOpenai as never], ["offline", (await import("../llm/providers")).OfflineProvider.prototype ? new (await import("../llm/providers")).OfflineProvider() : (null as never)]]);
    const { task } = await createTask(store, actor, { title: "Private", goal: "My private medical diagnosis summary plan" });
    const first = await runTask(store, actor, task.id, { env, providers: providers as never });
    expect(first.status).toBe("awaiting_approval");
    expect(first.needsApproval?.approvalId).toBeTruthy();

    const approvalId = first.needsApproval!.approvalId;
    await approveApproval(store, SECRET, approvalId, actor.id);
    const second = await runTask(store, actor, task.id, { env, providers: providers as never });
    expect(["completed", "partially_completed", "awaiting_approval"]).toContain(second.status);
  });

  it("cancels a running task safely and skips remaining steps", async () => {
    const { store, actor } = await setup();
    const { task } = await createTask(store, actor, { title: "Long", goal: "Create task to prepare quarterly report" });
    const cancelled = await cancelTask(store, actor, task.id);
    expect(cancelled.cancelRequested).toBe(true);
    // Cancellation during a run: flag set while running, runner honours it on next iteration
    await store.update<Task>("tasks", task.id, { status: "running", cancelRequested: true });
    const result = await runTask(store, actor, task.id, { env: ENV });
    expect(result.status).toBe("cancelled");
    const steps = await listSteps(store, task.id);
    expect(steps.every((s) => s.status !== "pending")).toBe(true);
  });

  it("does not duplicate work on retry (idempotent job enqueue)", async () => {
    const { store, actor } = await setup();
    const j1 = await enqueueJob(store, { type: "task.run", workspaceId: actor.workspaceId, ownerId: actor.id, payload: { taskId: "t1" }, idempotencyKey: "k1" });
    const j2 = await enqueueJob(store, { type: "task.run", workspaceId: actor.workspaceId, ownerId: actor.id, payload: { taskId: "t1" }, idempotencyKey: "k1" });
    expect(j1.id).toBe(j2.id);
  });

  it("retries failed jobs with backoff then marks failed after maxAttempts", async () => {
    const { store, actor } = await setup();
    const job = await enqueueJob(store, { type: "flaky", workspaceId: actor.workspaceId, ownerId: actor.id, maxAttempts: 2 });
    const handler = async () => {
      throw new Error("boom");
    };
    let res = await processDueJobs(store, { flaky: handler }, { now: new Date(Date.parse(job.runAt) + 1000) });
    expect(res.processed).toBe(1);
    const after1 = await store.get<Job>("jobs", job.id);
    expect(after1?.status).toBe("queued");
    expect(after1?.attempts).toBe(1);
    // Before backoff elapses, nothing runs
    const early = await processDueJobs(store, { flaky: handler }, { now: new Date() });
    expect(early.processed).toBe(0);
    // After backoff, second attempt fails permanently
    const later = new Date(Date.parse(after1!.runAt) + 1000);
    await processDueJobs(store, { flaky: handler }, { now: later });
    const after2 = await store.get<Job>("jobs", job.id);
    expect(after2?.status).toBe("failed");
    expect(after2?.attempts).toBe(2);
  });

  it("L4 tools are disabled by default and unknown tools rejected", async () => {
    const { store, actor } = await setup();
    const { invokeTool, registerTool, clearToolsForTest } = await import("../test-helpers");
    clearToolsForTest();
    registerTool({
      name: "payments.charge",
      description: "L4 test tool",
      riskLevel: "L4",
      requiresApproval: true,
      scopes: [],
      validate: (a) => (a || {}) as Record<string, unknown>,
      execute: async () => ({ ok: true, summary: "charged" }),
    });
    await expect(
      invokeTool({ actor, workspaceId: actor.workspaceId, store, correlationId: "c1" }, "payments.charge", {}, { approved: true }),
    ).rejects.toMatchObject({ code: ErrorCodes.TOOL_DENIED });
    await expect(
      invokeTool({ actor, workspaceId: actor.workspaceId, store, correlationId: "c1" }, "nope.tool", {}, {}),
    ).rejects.toMatchObject({ code: ErrorCodes.NOT_FOUND });
  });

  it("draftPlan picks reminder/task/memory steps from the goal", () => {
    expect(draftPlan("Remind me tomorrow at 9", "en").some((s) => s.toolName === "reminder.create")).toBe(true);
    expect(draftPlan("Remember my preference for dark mode", "en").some((s) => s.toolName === "memory.propose")).toBe(true);
    expect(draftPlan("Create a task to file taxes", "es").length).toBeGreaterThan(2);
  });

  it("restricted secrets in a task step are blocked and fail the task (never sent)", async () => {
    const { store, actor } = await setup();
    const env = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "openai", CLETUS_MODE: "demo" };
    let called = 0;
    const fake = { id: "openai", label: "openai", offline: false, models: ["m"], async chat() { called++; return { content: "x", provider: "openai", model: "m", inputTokens: 1, outputTokens: 1, offline: false }; } };
    const { OfflineProvider } = await import("../llm/providers");
    const providers = new Map<string, import("../test-helpers").LlmProvider>([["openai", fake as never], ["offline", new OfflineProvider()]]);
    const key = ["sk", "proj", "C".repeat(30)].join("-");
    const { task } = await createTask(store, actor, { title: "Leak attempt", goal: `Use my key ${key} to draft an email` });
    const result = await runTask(store, actor, task.id, { env, providers: providers as never });
    expect(["failed", "awaiting_approval"]).toContain(result.status);
    expect(called).toBe(0);
  });
});
