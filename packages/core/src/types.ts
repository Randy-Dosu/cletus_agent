/**
 * Cletus domain types. Every persisted record has id, workspaceId, ownerId,
 * createdAt, updatedAt, deletedAt (null unless soft-deleted).
 */

export interface BaseRecord {
  id: string;
  workspaceId: string | null;
  ownerId: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export type Language = "en" | "es";

export type Role = "owner" | "trusted_user" | "agent";

export class Permission {
  static readonly WORKSPACE_MANAGE = "workspace.manage";
  static readonly MEMBERS_INVITE = "members.invite";
  static readonly AUDIT_READ = "audit.read";
  static readonly POLICY_MANAGE = "policy.manage";
  static readonly LLM_APPROVE = "llm.approve";
  static readonly DEVICES_MANAGE = "devices.manage";
  static readonly INTEGRATIONS_MANAGE = "integrations.manage";
  static readonly EMERGENCY_STOP = "emergency_stop";
  static readonly SETTINGS_MANAGE = "settings.manage";
  static readonly TASKS_READ = "tasks.read";
  static readonly TASKS_WRITE = "tasks.write";
  static readonly PROJECTS_READ = "projects.read";
  static readonly PROJECTS_WRITE = "projects.write";
  static readonly FILES_READ = "files.read";
  static readonly FILES_WRITE = "files.write";
  static readonly MEMORY_READ = "memory.read";
  static readonly MEMORY_WRITE = "memory.write";
  static readonly CALENDAR_READ = "calendar.read";
  static readonly CALENDAR_WRITE = "calendar.write";
  static readonly RESEARCH = "research.run";
  static readonly VOICE_USE = "voice.use";
  static readonly VOICE_CLONE = "voice.clone";
  static readonly CHAT = "chat.use";
}

/** Scopes a trusted user may hold. Owner-only scopes are never delegable. */
export const OWNER_ONLY_PERMISSIONS: ReadonlySet<string> = new Set([
  Permission.WORKSPACE_MANAGE,
  Permission.MEMBERS_INVITE,
  Permission.AUDIT_READ,
  Permission.POLICY_MANAGE,
  Permission.LLM_APPROVE,
  Permission.DEVICES_MANAGE,
  Permission.INTEGRATIONS_MANAGE,
  Permission.EMERGENCY_STOP,
  Permission.SETTINGS_MANAGE,
  Permission.VOICE_CLONE,
]);

/** Default scopes granted to a trusted user on invitation. */
export const DEFAULT_TRUSTED_USER_PERMISSIONS: string[] = [
  Permission.CHAT,
  Permission.TASKS_READ,
  Permission.TASKS_WRITE,
  Permission.PROJECTS_READ,
  Permission.PROJECTS_WRITE,
  Permission.FILES_READ,
  Permission.FILES_WRITE,
  Permission.MEMORY_READ,
  Permission.MEMORY_WRITE,
];

export interface UserProfile extends BaseRecord {
  email: string;
  displayName: string;
  language: Language;
  timezone: string;
  role: Role;
  status: "active" | "suspended" | "revoked";
  /** demo/self-hosted auth only */
  passwordHash?: string;
  mfaEnabled: boolean;
  mfaSecret?: string | null;
  mfaRecoveryHashes?: string[];
  lastLoginAt?: string | null;
}

export interface Workspace extends BaseRecord {
  name: string;
  settings: WorkspaceSettings;
}

export interface WorkspaceSettings {
  language: Language;
  monthlyBudgetUsd: number;
  retentionDays: Record<string, number>;
  demo?: boolean;
}

export interface WorkspaceMember extends BaseRecord {
  userId: string;
  role: Role;
  status: "invited" | "active" | "suspended" | "revoked";
  inviterId: string | null;
  permissions: string[];
  joinedAt?: string | null;
}

export interface Invitation extends BaseRecord {
  workspaceId: string;
  email: string;
  role: Role;
  permissions: string[];
  tokenHash: string;
  inviterId: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  acceptedBy?: string | null;
  acceptedAt?: string | null;
}

export interface Session extends BaseRecord {
  userId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt?: string | null;
  mfaVerified: boolean;
  pendingMfa?: boolean;
  ip?: string | null;
  userAgent?: string | null;
}

export interface Project extends BaseRecord {
  name: string;
  description: string;
  createdBy: string;
  archived?: boolean;
}

export interface ProjectMember extends BaseRecord {
  projectId: string;
  userId: string;
  role: "owner" | "editor" | "viewer";
}

export type Classification = "public" | "internal" | "sensitive" | "restricted_secret";

export type AuditOutcome = "success" | "denied" | "failure" | "pending";

export interface AuditEvent extends BaseRecord {
  actorId: string | null;
  actorType: "user" | "agent" | "system";
  action: string;
  targetType: string | null;
  targetId: string | null;
  policyDecision: "allowed" | "denied" | "approval_required" | "blocked" | "recorded";
  outcome: AuditOutcome;
  correlationId: string | null;
  detail?: Record<string, unknown>;
}

export interface UsageLedgerEntry extends BaseRecord {
  actorId: string;
  provider: string;
  model: string;
  kind: "llm" | "speech" | "embedding";
  inputTokens?: number;
  outputTokens?: number;
  characters?: number;
  estimatedCostUsd: number;
  correlationId: string | null;
  taskId?: string | null;
  approved?: boolean;
}
