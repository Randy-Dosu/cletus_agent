import {
  DEFAULT_TRUSTED_USER_PERMISSIONS,
  OWNER_ONLY_PERMISSIONS,
  Permission,
  type Project,
  type ProjectMember,
  type Role,
  type WorkspaceMember,
} from "./types";

export interface Actor {
  id: string;
  workspaceId: string;
  role: Role;
  permissions: string[];
  status?: string;
}

/** Owner holds every permission. Trusted users hold exactly their granted set minus owner-only scopes. */
export function effectivePermissions(role: Role, granted: string[] = []): Set<string> {
  if (role === "owner") return new Set(Object.values(Permission));
  if (role === "agent") return new Set(granted.filter((p) => !OWNER_ONLY_PERMISSIONS.has(p)));
  return new Set(granted.filter((p) => !OWNER_ONLY_PERMISSIONS.has(p)));
}

export function actorFromMember(
  member: WorkspaceMember,
  user: { id: string; status?: string },
): Actor {
  return {
    id: user.id,
    workspaceId: member.workspaceId!,
    role: member.role,
    permissions: Array.from(effectivePermissions(member.role, member.permissions)),
    status: user.status,
  };
}

export function can(actor: Actor | null, permission: string): boolean {
  if (!actor) return false;
  if (actor.status && actor.status !== "active") return false;
  if (actor.role === "owner") return true;
  if (OWNER_ONLY_PERMISSIONS.has(permission)) return false;
  return actor.permissions.includes(permission);
}

/** Scopes that may be granted to a trusted user (used on invite and permission edits). */
export function grantablePermissions(requested: string[]): string[] {
  return Array.from(new Set(requested.filter((p) => !OWNER_ONLY_PERMISSIONS.has(p))));
}

export function defaultTrustedUserPermissions(): string[] {
  return [...DEFAULT_TRUSTED_USER_PERMISSIONS];
}

/** Private-by-default rules for personal resources. */
export function canReadPersonalResource(
  actor: Actor,
  resource: { ownerId: string | null; visibility?: string | null },
): boolean {
  if (!actor || actor.status === "revoked" || actor.status === "suspended") return false;
  if (resource.ownerId === actor.id) return true;
  if (actor.role === "owner" && resource.visibility === "workspace") return true;
  return false;
}

export function canAccessProject(
  actor: Actor,
  project: Project,
  members: ProjectMember[],
): "owner" | "editor" | "viewer" | null {
  if (!actor || actor.status === "revoked" || actor.status === "suspended") return null;
  if (actor.role === "owner" && project.workspaceId === actor.workspaceId) return "owner";
  const m = members.find((pm) => pm.projectId === project.id && pm.userId === actor.id && !pm.deletedAt);
  return m ? m.role : null;
}

/**
 * Delegated agent scopes are the intersection of the parent task scopes and the agent's own scopes;
 * agents can never expand permissions (AGENTS.md, Phase 9 acceptance).
 */
export function intersectScopes(parentScopes: string[], agentScopes: string[]): string[] {
  const agentSet = new Set(agentScopes.filter((s) => !OWNER_ONLY_PERMISSIONS.has(s)));
  return parentScopes.filter((s) => agentSet.has(s) && !OWNER_ONLY_PERMISSIONS.has(s));
}
