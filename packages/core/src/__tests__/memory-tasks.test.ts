import { describe, expect, it } from "vitest";
import {
  ErrorCodes,
  MemoryStore,
  acceptInvitation,
  createScheduledTask,
  dequeueTimeDuringQuietHours,
  deleteMemory,
  exportMemory,
  generateBriefing,
  inQuietHours,
  inviteTrustedUser,
  listMemory,
  listNotifications,
  nextOccurrence,
  processReminders,
  proposeMemory,
  registerOwner,
  retrieveMemory,
  toActorForTest,
  updateMemory,
  updateScheduledTask,
  type MemoryItem,
  type Notification,
  type Task,
} from "../test-helpers";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "o@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor = await toActorForTest(store, owner.user.id);
  return { store, actor };
}

describe("Phase 7 memory, tasks and proactive secretary", () => {
  it("memory lifecycle: propose, dedupe, approve, edit, delete, export", async () => {
    const { store, actor } = await setup();
    const a = await proposeMemory(store, actor, { content: "I prefer concise updates", category: "preference" });
    expect(a.status).toBe("proposed");
    const dup = await proposeMemory(store, actor, { content: "I prefer   concise updates", category: "preference" });
    expect(dup.id).toBe(a.id);

    await updateMemory(store, actor, a.id, { status: "active" });
    const retrieved = await retrieveMemory(store, actor, "concise updates");
    expect(retrieved.length).toBe(1);

    await updateMemory(store, actor, a.id, { content: "I prefer short bullet summaries" });
    await deleteMemory(store, actor, a.id);
    expect(await listMemory(store, actor)).toHaveLength(0);
    const exported = await exportMemory(store, actor);
    expect(exported.items.length).toBe(0); // deleted items excluded
  });

  it("expired memory is excluded from retrieval", async () => {
    const { store, actor } = await setup();
    const m = await proposeMemory(store, actor, { content: "Temporary project code name", expiresAt: new Date(Date.now() - 1000).toISOString() });
    await updateMemory(store, actor, m.id, { status: "active" });
    expect(await retrieveMemory(store, actor, "project code")).toHaveLength(0);
  });

  it("personal memory is private to its owner (trusted user cannot see or edit it)", async () => {
    const { store, actor } = await setup();
    const m = await proposeMemory(store, actor, { content: "Owner private preference" });
    const { token } = await inviteTrustedUser(store, actor, { email: "t@g.co", permissions: ["memory.read", "memory.write"] });
    const accepted = await acceptInvitation(store, { token, displayName: "T", password: "AnotherLongPass123" });
    const trusted = await toActorForTest(store, accepted.user.id);
    expect(await listMemory(store, trusted)).toHaveLength(0);
    await expect(updateMemory(store, trusted, m.id, { content: "hacked" })).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
    await expect(deleteMemory(store, trusted, m.id)).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
  });

  it("reminders: due reminder delivered once, quiet hours defer, recurring creates next occurrence", async () => {
    const { store, actor } = await setup();
    const noon = new Date("2026-12-15T12:00:00Z");
    const due = "2026-12-15T11:59:00.000Z";
    const task = await createScheduledTask(store, actor, { title: "Send invoice", dueAt: due, kind: "reminder" });
    const r1 = await processReminders(store, { now: noon });
    expect(r1.delivered).toBe(1);
    // Idempotent: second tick does not duplicate
    const r2 = await processReminders(store, { now: noon });
    expect(r2.delivered).toBe(0);
    const notifications = await listNotifications(store, actor);
    expect(notifications.filter((n) => n.kind === "reminder").length).toBe(1);

    // Recurring daily during quiet hours (23:30 UTC) is deferred to 07:00
    const quietTask = await createScheduledTask(store, actor, { title: "Daily standup", dueAt: "2026-12-15T23:29:00.000Z", recurrence: "daily" });
    const quietNow = new Date("2026-12-15T23:30:00Z");
    const r3 = await processReminders(store, { now: quietNow });
    expect(r3.deferred).toBeGreaterThanOrEqual(1);
    expect(r3.recurringCreated).toBeGreaterThanOrEqual(1);
    const allTasks = await store.list<Task>("tasks", { workspaceId: actor.workspaceId });
    expect(allTasks.filter((t) => t.title === "Daily standup").length).toBe(2);
    void task; void quietTask;
  });

  it("quiet hours evaluation and deferral", () => {
    const prefs = { quietHoursStart: "22:00", quietHoursEnd: "07:00", timezone: "UTC" };
    expect(inQuietHours(new Date("2026-12-15T23:30:00Z"), prefs)).toBe(true);
    expect(inQuietHours(new Date("2026-12-15T06:59:00Z"), prefs)).toBe(true);
    expect(inQuietHours(new Date("2026-12-15T12:00:00Z"), prefs)).toBe(false);
    const deferred = dequeueTimeDuringQuietHours(new Date("2026-12-15T23:30:00Z"), prefs);
    expect(deferred.toISOString()).toBe("2026-12-16T07:00:00.000Z");
    expect(nextOccurrence("2026-12-15T09:00:00.000Z", "daily")).toBe("2026-12-16T09:00:00.000Z");
    expect(nextOccurrence("2026-12-15T09:00:00.000Z", "weekly")).toBe("2026-12-22T09:00:00.000Z");
  });

  it("delegates to a project member only, and generates a briefing", async () => {
    const { store, actor } = await setup();
    const { token } = await inviteTrustedUser(store, actor, { email: "tu@g.co" });
    const accepted = await acceptInvitation(store, { token, displayName: "Trusted", password: "AnotherLongPass123" });
    const { createProject } = await import("../test-helpers");
    const project = await createProject(store, actor, { name: "Shared", memberIds: [accepted.user.id] });
    const delegated = await createScheduledTask(store, actor, {
      title: "Review contract", projectId: project.id, assigneeId: accepted.user.id,
      dueAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    expect(delegated.assigneeId).toBe(accepted.user.id);
    // Delegating outside the project fails
    await expect(
      createScheduledTask(store, actor, { title: "Out of scope", projectId: project.id, assigneeId: "usr_other" }),
    ).rejects.toMatchObject({ code: ErrorCodes.VALIDATION });

    const updated = await updateScheduledTask(store, actor, delegated.id, { priority: "high" });
    expect(updated.priority).toBe("high");

    const briefing = await generateBriefing(store, actor);
    expect(briefing.body).toContain("Pending approvals");
    expect(briefing.counts.upcoming).toBeGreaterThanOrEqual(0);
  });

  it("retries do not duplicate external reminders (idempotent tick)", async () => {
    const { store, actor } = await setup();
    const task = await createScheduledTask(store, actor, { title: "One-off", dueAt: "2026-12-15T11:59:30.000Z", kind: "reminder" });
    const noon = new Date("2026-12-15T12:00:00Z");
    await processReminders(store, { now: noon });
    await processReminders(store, { now: noon });
    await processReminders(store, { now: noon });
    const notes = await store.list<Notification>("notifications", { relatedTaskId: task.id });
    expect(notes.length).toBe(1);
    const mem = await store.list<MemoryItem>("memory_items");
    expect(Array.isArray(mem)).toBe(true);
  });
});
