import { describe, expect, it } from "vitest";
import {
  MemoryStore,
  type WorkspaceMember,
  acceptInvitation,
  createProject,
  login,
  registerOwner,
  resolveSession,
  setMemberStatus,
  inviteTrustedUser,
  updateMemberPermissions,
  listProjectsForActor,
  toActorForTest,
  can,
  Permission,
  ErrorCodes,
  isCletusError,
} from "../test-helpers";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "owner@example.com", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const ownerLogin = await login(store, { email: "owner@example.com", password: "VeryLongPass123" });
  const ownerActor = await toActorForTest(store, owner.user.id);
  return { store, owner, ownerActor, ownerToken: ownerLogin.token };
}

describe("Phase 2 identity and tenancy", () => {
  it("registers an owner, creates workspace and active session", async () => {
    const { store, owner, ownerToken } = await setup();
    expect(owner.user.role).toBe("owner");
    expect(owner.workspace.ownerId).toBe(owner.user.id);
    const resolved = await resolveSession(store, ownerToken);
    expect(resolved?.user.email).toBe("owner@example.com");
  });

  it("rejects weak passwords and duplicate emails", async () => {
    const store = new MemoryStore();
    await expect(
      registerOwner(store, { email: "a@b.co", password: "short", displayName: "A" }, { defaultBudgetUsd: 10 }),
    ).rejects.toMatchObject({ code: ErrorCodes.VALIDATION });
    const owner = await registerOwner(store, { email: "a@b.co", password: "VeryLongPass123", displayName: "A" }, { defaultBudgetUsd: 10 });
    expect(owner.user.role).toBe("owner");
    await expect(
      registerOwner(store, { email: "a@b.co", password: "VeryLongPass123", displayName: "A2" }, { defaultBudgetUsd: 10 }),
    ).rejects.toMatchObject({ code: ErrorCodes.CONFLICT });
  });

  it("invites a trusted user, accepts invite and enforces separate accounts", async () => {
    const { store, owner, ownerActor } = await setup();
    const { invitation, token } = await inviteTrustedUser(store, ownerActor, { email: "friend@example.com", permissions: ["chat.use", "workspace.manage"] });
    // owner-only permission is stripped when granted
    expect(invitation.permissions).not.toContain("workspace.manage");
    expect(invitation.permissions).toContain("chat.use");

    const accepted = await acceptInvitation(store, { token, displayName: "Friend", password: "AnotherLongPass123" });
    expect(accepted.user.role).toBe("trusted_user");
    expect(accepted.user.id).not.toBe(owner.user.id);

    const friendActor = await toActorForTest(store, accepted.user.id);
    expect(can(friendActor, Permission.CHAT)).toBe(true);
    expect(can(friendActor, Permission.AUDIT_READ)).toBe(false);
    expect(can(friendActor, Permission.LLM_APPROVE)).toBe(false);
    expect(can(friendActor, Permission.WORKSPACE_MANAGE)).toBe(false);
  });

  it("caps trusted users at 5", async () => {
    const { store, ownerActor } = await setup();
    for (let i = 0; i < 5; i++) {
      const { token } = await inviteTrustedUser(store, ownerActor, { email: `u${i}@example.com` });
      await acceptInvitation(store, { token, displayName: `U${i}`, password: "AnotherLongPass123" });
    }
    await expect(inviteTrustedUser(store, ownerActor, { email: "sixth@example.com" })).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
  });

  it("revoked trusted user loses access immediately (sessions revoked, actor denied)", async () => {
    const { store, ownerActor } = await setup();
    const { token } = await inviteTrustedUser(store, ownerActor, { email: "temp@example.com" });
    const accepted = await acceptInvitation(store, { token, displayName: "Temp", password: "AnotherLongPass123" });
    const friendLogin = await login(store, { email: "temp@example.com", password: "AnotherLongPass123" });
    expect(await resolveSession(store, friendLogin.token)).not.toBeNull();

    const members = await store.list<WorkspaceMember>("workspace_members", { workspaceId: ownerActor.workspaceId });
    const friendMember = members.find((m) => m.userId === accepted.user.id)!;
    await setMemberStatus(store, ownerActor, friendMember.id, "revoked");

    expect(await resolveSession(store, friendLogin.token)).toBeNull();
    const friendActor = await toActorForTest(store, accepted.user.id);
    expect(can(friendActor, Permission.CHAT)).toBe(false);
  });

  it("trusted user cannot grant themselves owner scopes", async () => {
    const { store, ownerActor } = await setup();
    const { token } = await inviteTrustedUser(store, ownerActor, { email: "t2@example.com" });
    const accepted = await acceptInvitation(store, { token, displayName: "T2", password: "AnotherLongPass123" });
    const friendActor = await toActorForTest(store, accepted.user.id);
    const members = await store.list<WorkspaceMember>("workspace_members", { workspaceId: ownerActor.workspaceId });
    const friendMember = members.find((m) => m.userId === accepted.user.id)!;
    await expect(updateMemberPermissions(store, friendActor, friendMember.id, ["workspace.manage"])).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
    const updated = await updateMemberPermissions(store, ownerActor, friendMember.id, ["chat.use", "policy.manage"]);
    // owner-only scope is stripped even when the owner attempts to grant it
    expect(updated.permissions).not.toContain("policy.manage");
  });

  it("enforces project-level sharing (private by default)", async () => {
    const { store, ownerActor } = await setup();
    const { token } = await inviteTrustedUser(store, ownerActor, { email: "p1@example.com" });
    const accepted = await acceptInvitation(store, { token, displayName: "P1", password: "AnotherLongPass123" });
    const friendActor = await toActorForTest(store, accepted.user.id);

    const privateProject = await createProject(store, ownerActor, { name: "Owner private" });
    const sharedProject = await createProject(store, ownerActor, { name: "Shared", memberIds: [accepted.user.id] });

    const ownerProjects = await listProjectsForActor(store, ownerActor);
    expect(ownerProjects.map((p) => p.id)).toEqual(expect.arrayContaining([privateProject.id, sharedProject.id]));

    const friendProjects = await listProjectsForActor(store, friendActor);
    expect(friendProjects.map((p) => p.id)).toEqual([sharedProject.id]);
    // a trusted user without projects.write cannot create a project
    await expect(createProject(store, { ...friendActor, permissions: [] }, { name: "Nope" })).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
  });

  it("audit events never include sensitive payload keys", async () => {
    const { store, ownerActor } = await setup();
    const events = await store.list("audit_events", { workspaceId: ownerActor.workspaceId });
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) {
      const serialized = JSON.stringify(e);
      expect(serialized).not.toMatch(/VeryLongPass123/);
    }
  });

  it("validates CletusError shape", () => {
    try {
      throw new Error("x");
    } catch (e) {
      expect(isCletusError(e)).toBe(false);
    }
  });
});
