import { describe, expect, it } from "vitest";
import {
  ACCOUNT_DELETION_GRACE_DAYS,
  ALERT_EVENT_DEFAULTS,
  ErrorCodes,
  MemoryStore,
  cancelAccountDeletion,
  createConversation,
  createScheduledTask,
  defaultAlertPrefs,
  expireStaleApprovals,
  getNotificationPreferences,
  login,
  processScheduledDeletions,
  registerOwner,
  scheduleAccountDeletion,
  toActorForTest,
  updateNotificationPreferences,
  updateScheduledTask,
  createApproval,
  checkPasswordPolicy,
  MIN_PASSWORD_LENGTH,
  type AuditEvent,
  type UserProfile,
} from "../test-helpers";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "o@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor = await toActorForTest(store, owner.user.id);
  return { store, actor, owner };
}

describe("Interface design support — account deletion, alert prefs, task completion, expiry audit", () => {
  it("schedules account deletion after 30 days, cancels on sign-in, and removes personal data once due", async () => {
    const { store, actor, owner } = await setup();
    await createConversation(store, actor, { title: "Private notes" });

    await expect(scheduleAccountDeletion(store, actor, { confirmEmail: "wrong@g.co" })).rejects.toMatchObject({ code: ErrorCodes.VALIDATION });

    const state = await scheduleAccountDeletion(store, actor, { confirmEmail: "O@G.CO" });
    expect(state.cancelsOnSignIn).toBe(true);
    const scheduled = await store.get<UserProfile>("users", owner.user.id);
    expect(scheduled?.deletionScheduledAt).toBeTruthy();
    const days = (Date.parse(scheduled!.deletionScheduledAt!) - Date.now()) / 86400_000;
    expect(Math.round(days)).toBe(ACCOUNT_DELETION_GRACE_DAYS);

    // Nothing is deleted during the grace period.
    const early = await processScheduledDeletions(store, { now: new Date() });
    expect(early.processed).toBe(0);

    // Signing in again cancels the request (login clears the schedule).
    await login(store, { email: "o@g.co", password: "VeryLongPass123" });
    const afterLogin = await store.get<UserProfile>("users", owner.user.id);
    expect(afterLogin?.deletionScheduledAt).toBeFalsy();

    // Schedule again and let the grace period elapse.
    await scheduleAccountDeletion(store, actor, { confirmEmail: "o@g.co" });
    const future = new Date(Date.now() + (ACCOUNT_DELETION_GRACE_DAYS + 1) * 86400_000);
    const result = await processScheduledDeletions(store, { now: future });
    expect(result.processed).toBe(1);
    expect(result.deletedRecords).toBeGreaterThanOrEqual(1);
    const deleted = await store.get<UserProfile>("users", owner.user.id);
    expect(deleted?.deletedAt).toBeTruthy();
    const convs = await store.list("conversations", { ownerId: owner.user.id });
    expect(convs.every((c) => Boolean(c.deletedAt))).toBe(true);

    // Cancelling a request that is already resolved is a no-op.
    const again = await cancelAccountDeletion(store, owner.user.id);
    expect(again?.deletionScheduledAt ?? null).toBeNull();
  });

  it("merges alert preferences over spec defaults without dropping fields", async () => {
    const { store, actor } = await setup();
    const initial = await getNotificationPreferences(store, actor, "UTC");
    expect(initial.alerts).toBeUndefined();

    const updated = await updateNotificationPreferences(store, actor, {
      alerts: { soundEnabled: false, volume: 4, events: { reminder_due: { sound: false, vibration: true, banner: true }, unknown_event: { sound: true, vibration: true, banner: true } } } as never,
    });
    expect(updated.alerts?.soundEnabled).toBe(false);
    expect(updated.alerts?.volume).toBe(1); // clamped
    expect(updated.alerts?.vibrationEnabled).toBe(true); // default kept
    expect(updated.alerts?.events.reminder_due.sound).toBe(false);
    expect(updated.alerts?.events.approval_needed.sound).toBe(true);
    expect(Object.keys(updated.alerts?.events || {}).sort()).toEqual(Object.keys(ALERT_EVENT_DEFAULTS).sort());

    const defaults = defaultAlertPrefs();
    expect(defaults.events.budget_threshold.sound).toBe(false);
    expect(defaults.events.approval_needed.vibration).toBe(true);
  });

  it("accepts 8-character passwords and rejects shorter ones", async () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(checkPasswordPolicy("Abcdef12").ok).toBe(true);
    const short = checkPasswordPolicy("Abcdef1");
    expect(short.ok).toBe(false);
    expect(short.problems.join(" ")).toContain("at least 8 characters");
    const store = new MemoryStore();
    await expect(registerOwner(store, { email: "short@g.co", password: "Abcdef1", displayName: "Short" }, { defaultBudgetUsd: 10 })).rejects.toMatchObject({ code: ErrorCodes.VALIDATION });
    const ok = await registerOwner(store, { email: "ok@g.co", password: "Abcdef12", displayName: "Ok" }, { defaultBudgetUsd: 10 });
    expect(ok.user.email).toBe("ok@g.co");
  });

  it("stamps completedAt when a task is completed and clears it when reopened", async () => {
    const { store, actor } = await setup();
    const task = await createScheduledTask(store, actor, { title: "Book meeting room", dueAt: null });
    const done = await updateScheduledTask(store, actor, task.id, { status: "completed" });
    expect(done.completedAt).toBeTruthy();
    const reopened = await updateScheduledTask(store, actor, task.id, { status: "planned" });
    expect(reopened.completedAt ?? null).toBeNull();
    const audits = await store.list<AuditEvent>("audit_events", { workspaceId: actor.workspaceId });
    expect(audits.some((a) => a.action === "task.completed")).toBe(true);
    expect(audits.some((a) => a.action === "task.reopened")).toBe(true);
  });

  it("records an audit event when a pending approval expires", async () => {
    const { store, actor } = await setup();
    const approval = await createApproval(store, "test-secret-long-enough-1234567890abcdef", {
      workspaceId: actor.workspaceId,
      requesterId: actor.id,
      kind: "llm_call",
      purpose: "chat.reply",
      provider: "openai",
      model: "gpt-4o-mini",
      riskLevel: "L3",
      classification: "sensitive",
      categories: ["personal_context"],
      sourceItems: ["message:new"],
      preview: "Draft a meeting agenda",
      payload: { purpose: "chat.reply" },
      ttlMinutes: -1,
    });
    expect(approval.status).toBe("pending");
    const expired = await expireStaleApprovals(store, actor.workspaceId);
    expect(expired).toBe(1);
    const audits = await store.list<AuditEvent>("audit_events", { workspaceId: actor.workspaceId });
    const ev = audits.find((a) => a.action === "approval.expired");
    expect(ev).toBeTruthy();
    expect(ev?.outcome).toBe("pending");
    expect(ev?.targetId).toBe(approval.id);
  });
});
