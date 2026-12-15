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
  static readonly EMAIL_READ = "email.read";
  static readonly EMAIL_WRITE = "email.write";
  static readonly GITHUB_READ = "github.read";
  static readonly GITHUB_WRITE = "github.write";
  static readonly DRIVE_READ = "drive.read";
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
  /** User-selected news categories, separate from remembered preferences. */
  newsTopics?: string[];
  role: Role;
  status: "active" | "suspended" | "revoked";
  /** demo/self-hosted auth only */
  passwordHash?: string;
  mfaEnabled: boolean;
  mfaSecret?: string | null;
  mfaRecoveryHashes?: string[];
  lastLoginAt?: string | null;
  /** Set when the account is scheduled for deletion. Data is removed after 30 days; signing in again cancels it. */
  deletionScheduledAt?: string | null;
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
  /** Owner kill switch: halts automations and external LLM disclosure until turned off. */
  emergencyStop?: boolean;
  /** Owner-chosen provider/model preference (must be on the configured allowlist to be used). */
  defaultProvider?: string | null;
  defaultModel?: string | null;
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

export interface Conversation extends BaseRecord {
  title: string;
  language: Language;
  classification: Classification;
  visibility: "private" | "workspace";
  projectId?: string | null;
  summary?: string | null;
}

export interface Message extends BaseRecord {
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  classification: Classification;
  provider?: string | null;
  model?: string | null;
  approvalId?: string | null;
  taskId?: string | null;
  pendingApprovalId?: string | null;
  meta?: Record<string, unknown>;
}

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired" | "consumed" | "invalidated";

export interface Approval extends BaseRecord {
  requesterId: string;
  approverId: string | null;
  kind: "llm_call" | "tool_call";
  status: ApprovalStatus;
  actionHash: string;
  expiresAt: string;
  purpose: string;
  provider: string | null;
  model: string | null;
  riskLevel: string;
  dataSummary: {
    classification: Classification;
    categories: string[];
    sourceItems: string[];
    preview: string;
    minimizedPreview: string;
    redactions: number;
    uncertainty?: string | null;
  };
  /** Exact request bound to the action hash. Never shown in listings. */
  payload: Record<string, unknown>;
  taskId?: string | null;
  stepId?: string | null;
  conversationId?: string | null;
  messageId?: string | null;
  decision?: { by: string | null; at: string | null; note?: string | null } | null;
}

export type TaskStatus =
  | "draft"
  | "planned"
  | "awaiting_approval"
  | "queued"
  | "running"
  | "paused"
  | "completed"
  | "partially_completed"
  | "failed"
  | "cancelled";

export type RiskLevel = "L0" | "L1" | "L2" | "L3" | "L4";

export interface Task extends BaseRecord {
  title: string;
  goal: string;
  language: Language;
  status: TaskStatus;
  assigneeId: string;
  createdBy: string;
  projectId?: string | null;
  conversationId?: string | null;
  riskLevel: RiskLevel;
  requiresApproval: boolean;
  resultSummary?: string | null;
  error?: string | null;
  pendingApprovalId?: string | null;
  dueAt?: string | null;
  priority?: "low" | "normal" | "high";
  completedAt?: string | null;
  cancelRequested?: boolean;
}

export interface TaskStep extends BaseRecord {
  taskId: string;
  index: number;
  title: string;
  description: string;
  kind: "llm" | "tool" | "manual";
  toolName?: string | null;
  toolArgs?: Record<string, unknown> | null;
  status: "pending" | "running" | "awaiting_approval" | "completed" | "failed" | "skipped" | "cancelled";
  riskLevel: RiskLevel;
  requiresApproval: boolean;
  result?: string | null;
  error?: string | null;
  approvalId?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
}

export interface Job extends BaseRecord {
  type: string;
  payload: Record<string, unknown>;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  runAt: string;
  attempts: number;
  maxAttempts: number;
  idempotencyKey?: string | null;
  lastError?: string | null;
  finishedAt?: string | null;
}

export interface LlmCallRecord extends BaseRecord {
  actorId: string;
  provider: string;
  model: string;
  purpose: string;
  classification: Classification;
  decision: "auto_allowed" | "approved" | "blocked_secret" | "denied_budget" | "denied_policy" | "error";
  approvalId?: string | null;
  correlationId: string | null;
  conversationId?: string | null;
  taskId?: string | null;
  inputTokensEstimate?: number;
  outputTokensEstimate?: number;
  latencyMs?: number;
  errorCode?: string | null;
}

export interface TaskPlanStep {
  title: string;
  description: string;
  kind: "llm" | "tool" | "manual";
  toolName?: string | null;
  toolArgs?: Record<string, unknown> | null;
  riskLevel: RiskLevel;
  requiresApproval: boolean;
}

export interface Device extends BaseRecord {
  name: string;
  platform: string;
  agentVersion: string;
  status: "active" | "revoked" | "paused";
  /** Hashed short-lived device credential; raw token only ever shown once at registration. */
  credentialHash: string;
  credentialExpiresAt: string | null;
  credentialRotatedAt?: string | null;
  lastSeenAt: string | null;
  pausedAt?: string | null;
  revokedAt?: string | null;
  approvedRoots: string[];
  allowlistedApps: string[];
  os?: string | null;
}

export type DeviceCommandType = "file.list" | "file.read" | "file.write" | "file.create" | "app.launch" | "dev.status";

export interface DeviceCommand extends BaseRecord {
  deviceId: string;
  type: DeviceCommandType;
  args: Record<string, unknown>;
  status: "pending" | "delivered" | "completed" | "failed" | "expired" | "cancelled";
  commandId: string;
  expiresAt: string;
  signature: string;
  approvalId?: string | null;
  result?: { ok: boolean; summary: string; data?: Record<string, unknown> } | null;
  error?: string | null;
  requestedBy: string;
  deliveredAt?: string | null;
  finishedAt?: string | null;
}

export interface VoiceAsset extends BaseRecord {
  name: string;
  language: Language;
  purpose: string;
  storagePath: string;
  mime: string;
  durationSeconds: number | null;
  /** Explicit confirmation that the sample is the owner's own voice. */
  ownershipConfirmed: boolean;
  consentRecord: { confirmedByName: string; confirmedAt: string; statement: string };
  provider: string | null;
  status: "pending_review" | "approved" | "rejected" | "deleted";
  deletedAt?: string | null;
}

export interface SpeechUsageRecord extends BaseRecord {
  kind: "stt" | "tts";
  provider: string;
  characters?: number;
  seconds?: number;
  estimatedCostUsd: number;
  language: Language;
}

export interface MemoryItem extends BaseRecord {
  scope: "personal" | "project";
  projectId?: string | null;
  category: string;
  content: string;
  source: string;
  sourceRef?: string | null;
  confidence: number;
  status: "proposed" | "active" | "archived";
  expiresAt?: string | null;
  lastUsedAt?: string | null;
}

export interface Notification extends BaseRecord {
  userId: string;
  kind: "reminder" | "briefing" | "system" | "approval";
  title: string;
  body: string;
  channel: "in_app" | "email";
  status: "pending" | "delivered" | "failed" | "read";
  scheduledFor: string;
  deliveredAt?: string | null;
  relatedTaskId?: string | null;
  emailOutbox?: { to: string; subject: string; body: string } | null;
}

export interface NotificationPreferences extends BaseRecord {
  userId: string;
  emailEnabled: boolean;
  quietHoursStart: string | null; // "22:00"
  quietHoursEnd: string | null; // "07:00"
  briefingEnabled: boolean;
  briefingCron: string; // "0 8 * * *" (UTC)
  timezone: string;
  /** Alert delivery controls (design spec: sound/vibration once at top, per-event switches below). */
  alerts?: {
    soundEnabled: boolean;
    vibrationEnabled: boolean;
    volume: number; // 0..1
    urgentBreaksQuietHours: boolean;
    events: Record<string, { sound: boolean; vibration: boolean; banner: boolean }>;
  };
}

export interface Integration extends BaseRecord {
  provider: string;
  accountEmail?: string | null;
  accountId?: string | null;
  scopes: string[];
  status: "connected" | "revoked" | "error";
  /** Encrypted token bundle. Never returned by APIs, never logged. */
  tokenCiphertext?: string | null;
  tokenExpiresAt?: string | null;
  connectedBy?: string | null;
  lastUsedAt?: string | null;
  lastError?: string | null;
  revokedAt?: string | null;
  settings?: Record<string, unknown>;
}
