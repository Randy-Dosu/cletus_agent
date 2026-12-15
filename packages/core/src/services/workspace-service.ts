import { checkPasswordPolicy, hashSessionToken, normalizeEmail, newSessionToken } from "../auth";
import { hashPassword } from "../crypto";
import { CletusError, ErrorCodes } from "../errors";
import { isExpired, newId, nowIso } from "../ids";
import { can, effectivePermissions, grantablePermissions, type Actor } from "../permissions";
import type { Store } from "../store";
import {
  Permission,
  type Invitation,
  type Project,
  type ProjectMember,
  type UserProfile,
  type Workspace,
  type WorkspaceMember,
  type WorkspaceSettings,
} from "../types";
import { recordAudit } from "./audit-service";
import { revokeAllSessions } from "./auth-service";

export const MAX_TRUSTED_USERS = 5;
export const INVITATION_TTL_DAYS = 7;

export async function getWorkspace(store: Store, workspaceId: string): Promise<Workspace> {
  const ws = await store.get<Workspace>("workspaces", workspaceId);
  if (!ws || ws.deletedAt) throw new CletusError(ErrorCodes.NOT_FOUND, "Workspace not found", 404);
  return ws;
}

export async function updateWorkspaceSettings(
  store: Store,
  actor: Actor,
  patch: Partial<WorkspaceSettings>,
): Promise<Workspace> {
  if (!can(actor, Permission.SETTINGS_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Owner only", 403);
  const ws = await getWorkspace(store, actor.workspaceId);
  const next: WorkspaceSettings = { ...ws.settings };
  if (patch.language === "en" || patch.language === "es") next.language = patch.language;
  if (typeof patch.monthlyBudgetUsd === "number" && patch.monthlyBudgetUsd >= 0) next.monthlyBudgetUsd = patch.monthlyBudgetUsd;
  if (patch.retentionDays && typeof patch.retentionDays === "object") next.retentionDays = { ...ws.settings.retentionDays, ...patch.retentionDays };
  if (patch.defaultProvider !== undefined) next.defaultProvider = patch.defaultProvider ? String(patch.defaultProvider).slice(0, 40) : null;
  if (patch.defaultModel !== undefined) next.defaultModel = patch.defaultModel ? String(patch.defaultModel).slice(0, 80) : null;
  const updated = await store.update<Workspace>("workspaces", ws.id, { settings: next });
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "workspace.settings_updated",
    targetType: "workspace",
    targetId: ws.id,
    outcome: "success",
    detail: { keys: Object.keys(patch) },
  });
  return updated;
}

export async function listMembers(store: Store, workspaceId: string): Promise<WorkspaceMember[]> {
  const members = await store.list<WorkspaceMember>("workspace_members", { workspaceId });
  return members.filter((m) => !m.deletedAt);
}

export async function getActorForUser(store: Store, user: UserProfile): Promise<Actor> {
  const members = await store.list<WorkspaceMember>("workspace_members", { workspaceId: user.workspaceId!, userId: user.id });
  const member = members.find((m) => !m.deletedAt && m.status === "active");
  if (!member) {
    return { id: user.id, workspaceId: user.workspaceId!, role: user.role, permissions: [], status: user.status };
  }
  return {
    id: user.id,
    workspaceId: member.workspaceId!,
    role: member.role,
    permissions: Array.from(effectivePermissions(member.role, member.permissions)),
    status: user.status,
  };
}

export async function inviteTrustedUser(
  store: Store,
  actor: Actor,
  input: { email: string; permissions?: string[]; role?: "trusted_user" },
): Promise<{ invitation: Invitation; token: string }> {
  if (!can(actor, Permission.MEMBERS_INVITE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Owner only", 403);
  const email = normalizeEmail(input.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new CletusError(ErrorCodes.VALIDATION, "A valid email is required");

  const existingUser = (await store.list<UserProfile>("users", { email })).find((u) => !u.deletedAt);
  if (existingUser && existingUser.workspaceId === actor.workspaceId) {
    throw new CletusError(ErrorCodes.CONFLICT, "This person is already a member of the workspace", 409);
  }

  const pending = (await store.list<Invitation>("invitations", { workspaceId: actor.workspaceId })).filter(
    (i) => i.status === "pending" && !i.deletedAt && !isExpired(i.expiresAt),
  );
  if (pending.some((i) => i.email === email)) throw new CletusError(ErrorCodes.CONFLICT, "An invitation is already pending for this email", 409);

  const activeTrusted = (await listMembers(store, actor.workspaceId)).filter((m) => m.role === "trusted_user" && m.status === "active");
  if (activeTrusted.length >= MAX_TRUSTED_USERS) {
    throw new CletusError(ErrorCodes.FORBIDDEN, `MVP limit reached: at most ${MAX_TRUSTED_USERS} trusted users`, 403);
  }

  const token = newSessionToken();
  const tokenHash = hashSessionToken(token);
  const ts = nowIso();
  const permissions = input.permissions?.length ? grantablePermissions(input.permissions) : defaultPermissionsForInvite();
  const invitation: Invitation = {
    id: newId("inv"),
    workspaceId: actor.workspaceId,
    ownerId: actor.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    email,
    role: "trusted_user",
    permissions,
    tokenHash,
    inviterId: actor.id,
    status: "pending",
    expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86400_000).toISOString(),
  };
  await store.insert("invitations", invitation);
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "member.invited",
    targetType: "invitation",
    targetId: invitation.id,
    outcome: "success",
    detail: { permissionCount: permissions.length },
  });
  return { invitation, token };
}

function defaultPermissionsForInvite(): string[] {
  return grantablePermissions([
    Permission.CHAT,
    Permission.TASKS_READ,
    Permission.TASKS_WRITE,
    Permission.PROJECTS_READ,
    Permission.PROJECTS_WRITE,
    Permission.FILES_READ,
    Permission.FILES_WRITE,
    Permission.MEMORY_READ,
    Permission.MEMORY_WRITE,
  ]);
}

export async function acceptInvitation(
  store: Store,
  input: { token: string; displayName: string; password: string; language?: "en" | "es"; timezone?: string },
): Promise<{ user: UserProfile; member: WorkspaceMember }> {
  const invitations = await store.list<Invitation>("invitations", { tokenHash: hashSessionToken(input.token) });
  const invitation = invitations.find((i) => !i.deletedAt && i.status === "pending");
  if (!invitation) throw new CletusError(ErrorCodes.NOT_FOUND, "Invitation is invalid or already used", 404);
  if (isExpired(invitation.expiresAt)) {
    await store.update<Invitation>("invitations", invitation.id, { status: "expired" });
    throw new CletusError(ErrorCodes.APPROVAL_EXPIRED, "Invitation has expired", 410);
  }
  const policy = checkPasswordPolicy(input.password);
  if (!policy.ok) throw new CletusError(ErrorCodes.VALIDATION, policy.problems.join(" "));

  const existing = (await store.list<UserProfile>("users", { email: invitation.email })).find((u) => !u.deletedAt);
  if (existing) throw new CletusError(ErrorCodes.CONFLICT, "An account with this email already exists", 409);

  const ts = nowIso();
  const userId = newId("usr");
  const user: UserProfile = {
    id: userId,
    workspaceId: invitation.workspaceId,
    ownerId: userId,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    email: invitation.email,
    displayName: input.displayName.trim() || invitation.email.split("@")[0],
    language: input.language === "es" ? "es" : "en",
    timezone: input.timezone || "UTC",
    role: "trusted_user",
    status: "active",
    passwordHash: hashPassword(input.password),
    mfaEnabled: false,
    mfaSecret: null,
    mfaRecoveryHashes: [],
  };
  await store.insert("users", user);

  const member: WorkspaceMember = {
    id: newId("mem"),
    workspaceId: invitation.workspaceId,
    ownerId: userId,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    userId,
    role: "trusted_user",
    status: "active",
    inviterId: invitation.inviterId,
    permissions: grantablePermissions(invitation.permissions),
    joinedAt: ts,
  };
  await store.insert("workspace_members", member);
  await store.update<Invitation>("invitations", invitation.id, { status: "accepted", acceptedBy: userId, acceptedAt: ts });

  await recordAudit(store, {
    workspaceId: invitation.workspaceId,
    actorId: userId,
    action: "member.invitation_accepted",
    targetType: "invitation",
    targetId: invitation.id,
    outcome: "success",
  });
  return { user, member };
}

export async function revokeInvitation(store: Store, actor: Actor, invitationId: string): Promise<Invitation> {
  if (!can(actor, Permission.MEMBERS_INVITE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Owner only", 403);
  const invitation = await store.get<Invitation>("invitations", invitationId);
  if (!invitation || invitation.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Invitation not found", 404);
  const updated = await store.update<Invitation>("invitations", invitationId, { status: "revoked" });
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "member.invitation_revoked",
    targetType: "invitation",
    targetId: invitationId,
    outcome: "success",
  });
  return updated;
}

export async function updateMemberPermissions(
  store: Store,
  actor: Actor,
  memberId: string,
  permissions: string[],
): Promise<WorkspaceMember> {
  if (!can(actor, Permission.WORKSPACE_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Owner only", 403);
  const member = await store.get<WorkspaceMember>("workspace_members", memberId);
  if (!member || member.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Member not found", 404);
  if (member.role === "owner") throw new CletusError(ErrorCodes.FORBIDDEN, "Owner permissions cannot be changed", 403);
  const updated = await store.update<WorkspaceMember>("workspace_members", memberId, { permissions: grantablePermissions(permissions) });
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "member.permissions_updated",
    targetType: "member",
    targetId: memberId,
    outcome: "success",
    detail: { permissionCount: updated.permissions.length },
  });
  return updated;
}

/** Suspension/revocation takes effect immediately: all sessions are revoked. */
export async function setMemberStatus(
  store: Store,
  actor: Actor,
  memberId: string,
  status: "active" | "suspended" | "revoked",
): Promise<WorkspaceMember> {
  if (!can(actor, Permission.WORKSPACE_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Owner only", 403);
  const member = await store.get<WorkspaceMember>("workspace_members", memberId);
  if (!member || member.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Member not found", 404);
  if (member.role === "owner") throw new CletusError(ErrorCodes.FORBIDDEN, "The owner account cannot be suspended or revoked", 403);
  const updated = await store.update<WorkspaceMember>("workspace_members", memberId, { status });
  if (status !== "active") {
    await revokeAllSessions(store, member.userId);
    const user = await store.get<UserProfile>("users", member.userId);
    if (user) await store.update<UserProfile>("users", member.userId, { status: status === "revoked" ? "revoked" : "suspended" });
  } else {
    const user = await store.get<UserProfile>("users", member.userId);
    if (user) await store.update<UserProfile>("users", member.userId, { status: "active" });
  }
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: `member.${status === "active" ? "reactivated" : status}`,
    targetType: "member",
    targetId: memberId,
    outcome: "success",
  });
  return updated;
}

// --- Projects & shared collaboration ---

export async function createProject(
  store: Store,
  actor: Actor,
  input: { name: string; description?: string; memberIds?: string[] },
): Promise<Project> {
  if (!can(actor, Permission.PROJECTS_WRITE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted", 403);
  if (!input.name?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Project name is required");
  const ts = nowIso();
  const project: Project = {
    id: newId("prj"),
    workspaceId: actor.workspaceId,
    ownerId: actor.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    name: input.name.trim().slice(0, 120),
    description: (input.description || "").slice(0, 1000),
    createdBy: actor.id,
  };
  await store.insert("projects", project);
  const pm: ProjectMember = {
    id: newId("prm"),
    workspaceId: actor.workspaceId,
    ownerId: actor.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    projectId: project.id,
    userId: actor.id,
    role: "owner",
  };
  await store.insert("project_members", pm);
  for (const uid of input.memberIds || []) {
    if (uid === actor.id) continue;
    const target = await store.get<UserProfile>("users", uid);
    if (!target || target.workspaceId !== actor.workspaceId) continue;
    await store.insert<ProjectMember>("project_members", {
      id: newId("prm"),
      workspaceId: actor.workspaceId,
      ownerId: actor.id,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
      projectId: project.id,
      userId: uid,
      role: "viewer",
    });
  }
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "project.created",
    targetType: "project",
    targetId: project.id,
    outcome: "success",
  });
  return project;
}

export async function listProjectsForActor(store: Store, actor: Actor): Promise<Project[]> {
  const projects = (await store.list<Project>("projects", { workspaceId: actor.workspaceId })).filter((p) => !p.deletedAt);
  if (actor.role === "owner") return projects;
  const memberships = (await store.list<ProjectMember>("project_members", { workspaceId: actor.workspaceId, userId: actor.id })).filter(
    (pm) => !pm.deletedAt,
  );
  const allowed = new Set(memberships.map((pm) => pm.projectId));
  return projects.filter((p) => allowed.has(p.id));
}
