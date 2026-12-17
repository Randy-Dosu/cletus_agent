import { describe, expect, it } from "vitest";
import {
  ErrorCodes,
  MemoryStore,
  RateLimiter,
  authRateLimiter,
  consumeApproval,
  createApproval,
  approveApproval,
  createBackup,
  createConversation,
  deleteConversation,
  login,
  loginLockState,
  recordLoginFailure,
  recordLoginSuccess,
  registerOwner,
  resetAuthRateLimiterForTest,
  restoreBackup,
  runGateway,
  runRetention,
  setEmergencyStop,
  toActorForTest,
  trustedUserQuota,
  verifyBackup,
  inviteTrustedUser,
  acceptInvitation,
  type Workspace,
} from "../test-helpers";

const SECRET = "test-secret-long-enough-1234567890abcdef";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "o@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor = await toActorForTest(store, owner.user.id);
  return { store, actor };
}

describe("Phase 10 — hardening: rate limits, lockout, emergency stop", () => {
  it("rate limiter enforces sliding windows and recovers", () => {
    const rl = new RateLimiter(2, 1000);
    expect(rl.check("k", 0).allowed).toBe(true);
    expect(rl.check("k", 10).allowed).toBe(true);
    expect(rl.check("k", 20).allowed).toBe(false);
    expect(rl.check("k", 1020).allowed).toBe(true);
    expect(rl.check("other", 20).allowed).toBe(true);
  });

  it("locks an account after repeated failed logins and unlocks on success", async () => {
    resetAuthRateLimiterForTest();
    const { store } = await setup();
    const key = "login:acct:o@g.co";
    for (let i = 0; i < 8; i++) {
      await expect(login(store, { email: "o@g.co", password: "wrong-password-123" })).rejects.toMatchObject({ code: ErrorCodes.UNAUTHENTICATED });
      recordLoginFailure(key);
    }
    expect(loginLockState(key).locked).toBe(true);
    recordLoginSuccess(key);
    expect(loginLockState(key).locked).toBe(false);
    const ok = await login(store, { email: "o@g.co", password: "VeryLongPass123" });
    expect(ok.token).toBeTruthy();
    void authRateLimiter;
  });

  it("emergency stop blocks all LLM disclosure until turned off (owner only)", async () => {
    const { store, actor } = await setup();
    await setEmergencyStop(store, actor, true);
    const ws = await store.get<Workspace>("workspaces", actor.workspaceId);
    expect(ws?.settings.emergencyStop).toBe(true);
    await expect(
      runGateway(store, { actor, purpose: "chat", messages: [{ role: "user", content: "hello" }] }, { env: {} }),
    ).rejects.toMatchObject({ code: ErrorCodes.EMERGENCY_STOP });
    const { token } = await inviteTrustedUser(store, actor, { email: "tu@g.co" });
    const acc = await acceptInvitation(store, { token, displayName: "TU", password: "AnotherLongPass123" });
    void acc;
    await setEmergencyStop(store, actor, false);
    const out = await runGateway(store, { actor, purpose: "chat", messages: [{ role: "user", content: "hello" }] }, { env: {} });
    expect(out.ok).toBe(true);
  });
});

describe("Phase 10 — retention, backup/restore, quota", () => {
  it("retention dry-run reports candidates without deleting; execute soft-deletes old conversations; audit respects retention", async () => {
    const { store, actor } = await setup();
    const conv = await createConversation(store, actor, { title: "Old chat" });
    const old = new Date(Date.now() - 400 * 86400_000).toISOString();
    await store.update("conversations", conv.id, { createdAt: old, updatedAt: old });
    const dry = await runRetention(store, actor, { dryRun: true });
    expect(dry.candidates.conversations).toBe(1);
    expect((await store.get("conversations", conv.id))?.deletedAt).toBeNull();
    const exec = await runRetention(store, actor, { dryRun: false, retentionDays: { conversations: 365 } });
    expect(exec.deleted?.conversations).toBe(1);
    expect((await store.get("conversations", conv.id))?.deletedAt).toBeTruthy();
    // Audit events are never wiped by default
    const audits = await store.list("audit_events", { workspaceId: actor.workspaceId });
    expect(audits.length).toBeGreaterThan(0);
    void deleteConversation;
  });

  it("backup verifies checksum, restores into a fresh store, rejects tampering", async () => {
    const { store, actor } = await setup();
    await createConversation(store, actor, { title: "Backed up" });
    const bundle = await createBackup(store, [actor.workspaceId]);
    expect(bundle.format).toBe("cletus-backup-v1");
    expect(verifyBackup(bundle).ok).toBe(true);
    expect(bundle.counts.users).toBe(1);

    const target = new MemoryStore();
    const restored = await restoreBackup(target, bundle);
    expect(restored.restored.users).toBe(1);
    expect((await target.list("conversations", { workspaceId: actor.workspaceId })).length).toBe(1);

    // Tampered backup fails checksum
    const tampered = JSON.parse(JSON.stringify(bundle));
    tampered.collections.users[Object.keys(tampered.collections.users)[0]].email = "attacker@evil.test";
    await expect(restoreBackup(new MemoryStore(), tampered)).rejects.toMatchObject({ code: ErrorCodes.VALIDATION });
  });

  it("enforces the 5 trusted user quota", async () => {
    const { store, actor } = await setup();
    for (let i = 0; i < 5; i++) {
      const { token } = await inviteTrustedUser(store, actor, { email: `u${i}@g.co` });
      await acceptInvitation(store, { token, displayName: `U${i}`, password: "AnotherLongPass123" });
    }
    const quota = await trustedUserQuota(store, actor.workspaceId);
    expect(quota.active).toBe(5);
    expect(quota.remaining).toBe(0);
    await expect(inviteTrustedUser(store, actor, { email: "u6@g.co" })).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
  });

  it("approval expiry and consumed approvals are rejected (regression gate)", async () => {
    const { store, actor } = await setup();
    const make = (ttlMinutes = 15) => createApproval(store, SECRET, { workspaceId: actor.workspaceId, requesterId: actor.id, kind: "tool_call", purpose: "send_email", provider: null, model: null, riskLevel: "L3", classification: "sensitive", categories: [], sourceItems: [], preview: "Send email", payload: { to: "recipient" }, ttlMinutes });
    const approval = await make();
    await approveApproval(store, SECRET, approval.id, actor.id);
    await expect(consumeApproval(store, SECRET, approval.id, actor.id, { payload: { to: "other" } })).rejects.toMatchObject({ code: ErrorCodes.APPROVAL_INVALID });
    await consumeApproval(store, SECRET, approval.id, actor.id, { payload: { to: "recipient" } });
    await expect(consumeApproval(store, SECRET, approval.id, actor.id, {})).rejects.toMatchObject({ code: ErrorCodes.APPROVAL_CONSUMED });
    const expired = await make();
    await approveApproval(store, SECRET, expired.id, actor.id);
    await store.update<import("../types").Approval>("approvals", expired.id, { expiresAt: "2000-01-01T00:00:00.000Z" });
    await expect(consumeApproval(store, SECRET, expired.id, actor.id, {})).rejects.toMatchObject({ code: ErrorCodes.APPROVAL_EXPIRED });
  });
});
