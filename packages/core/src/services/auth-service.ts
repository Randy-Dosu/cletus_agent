import { hashPassword, verifyPassword } from "../crypto";
import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso, randomToken, isExpired } from "../ids";
import {
  checkPasswordPolicy,
  generateRecoveryCodes,
  hashRecoveryCode,
  hashSessionToken,
  newSessionToken,
  normalizeEmail,
  pendingMfaExpiry,
  sessionExpiry,
  SESSION_TTL_HOURS,
} from "../auth";
import { generateTotpSecret, verifyTotp } from "../totp";
import type { Store } from "../store";
import type { Session, UserProfile, Workspace, WorkspaceMember, WorkspaceSettings } from "../types";
import { recordAudit } from "./audit-service";

export interface RegisterOwnerInput {
  email: string;
  password: string;
  displayName: string;
  language?: "en" | "es";
  timezone?: string;
}

export interface RegisterResult {
  user: UserProfile;
  workspace: Workspace;
  member: WorkspaceMember;
}

export async function registerOwner(
  store: Store,
  input: RegisterOwnerInput,
  opts: { defaultBudgetUsd: number },
): Promise<RegisterResult> {
  const email = normalizeEmail(input.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new CletusError(ErrorCodes.VALIDATION, "A valid email is required");
  const policy = checkPasswordPolicy(input.password);
  if (!policy.ok) throw new CletusError(ErrorCodes.VALIDATION, policy.problems.join(" "));
  const existing = await store.list<UserProfile>("users", { email });
  if (existing.length > 0) throw new CletusError(ErrorCodes.CONFLICT, "An account with this email already exists", 409);

  const ts = nowIso();
  const userId = newId("usr");
  const workspaceId = newId("ws");
  const user: UserProfile = {
    id: userId,
    workspaceId,
    ownerId: userId,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    email,
    displayName: input.displayName.trim() || email.split("@")[0],
    language: input.language === "es" ? "es" : "en",
    timezone: input.timezone || "UTC",
    role: "owner",
    status: "active",
    passwordHash: hashPassword(input.password),
    mfaEnabled: false,
    mfaSecret: null,
    mfaRecoveryHashes: [],
  };
  await store.insert("users", user);

  const settings: WorkspaceSettings = {
    language: user.language,
    monthlyBudgetUsd: opts.defaultBudgetUsd,
    retentionDays: { conversations: 365, files: 365, audit: 365, usage: 730, memory: 365 },
  };
  const workspace: Workspace = {
    id: workspaceId,
    workspaceId,
    ownerId: userId,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    name: `${user.displayName}'s workspace`,
    settings,
  };
  await store.insert("workspaces", workspace);

  const member: WorkspaceMember = {
    id: newId("mem"),
    workspaceId,
    ownerId: userId,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    userId,
    role: "owner",
    status: "active",
    inviterId: null,
    permissions: [],
    joinedAt: ts,
  };
  await store.insert("workspace_members", member);

  await recordAudit(store, {
    workspaceId,
    actorId: userId,
    action: "auth.owner_registered",
    targetType: "user",
    targetId: userId,
    outcome: "success",
  });

  return { user, workspace, member };
}

export interface LoginResult {
  session: Session;
  token: string;
  user: UserProfile;
  mfaRequired: boolean;
}

export async function login(
  store: Store,
  input: { email: string; password: string; ip?: string | null; userAgent?: string | null },
): Promise<LoginResult> {
  const email = normalizeEmail(input.email);
  const users = await store.list<UserProfile>("users", { email });
  const user = users.find((u) => !u.deletedAt);
  // Constant-time-ish: always run a hash comparison to reduce user enumeration timing.
  const dummyHash = "scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const ok = verifyPassword(input.password, user?.passwordHash ?? dummyHash);
  if (!user || !ok) {
    await recordAudit(store, {
      workspaceId: user?.workspaceId ?? null,
      actorId: user?.id ?? null,
      action: "auth.login_failed",
      outcome: "denied",
      policyDecision: "denied",
      detail: { reason: "invalid_credentials" },
    });
    throw new CletusError(ErrorCodes.UNAUTHENTICATED, "Invalid email or password", 401);
  }
  if (user.status !== "active") {
    await recordAudit(store, {
      workspaceId: user.workspaceId,
      actorId: user.id,
      action: "auth.login_blocked",
      outcome: "denied",
      policyDecision: "denied",
      detail: { reason: user.status },
    });
    throw new CletusError(ErrorCodes.FORBIDDEN, "This account is not active", 403);
  }

  const token = newSessionToken();
  const ts = nowIso();
  const mfaRequired = Boolean(user.mfaEnabled && user.mfaSecret);
  const session: Session = {
    id: newId("ses"),
    workspaceId: user.workspaceId,
    ownerId: user.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    userId: user.id,
    tokenHash: hashSessionToken(token),
    expiresAt: mfaRequired ? pendingMfaExpiry() : sessionExpiry(SESSION_TTL_HOURS),
    revokedAt: null,
    mfaVerified: !mfaRequired,
    pendingMfa: mfaRequired,
    ip: input.ip ?? null,
    userAgent: input.userAgent ? input.userAgent.slice(0, 200) : null,
  };
  await store.insert("sessions", session);

  if (!mfaRequired) {
    // Signing in cancels a pending account deletion (design spec: deletion can be reversed for 30 days).
    const patch: Partial<UserProfile> = { lastLoginAt: ts };
    if (user.deletionScheduledAt) patch.deletionScheduledAt = null;
    await store.update<UserProfile>("users", user.id, patch);
    if (user.deletionScheduledAt) {
      await recordAudit(store, {
        workspaceId: user.workspaceId,
        actorId: user.id,
        action: "account.deletion_cancelled",
        targetType: "user",
        targetId: user.id,
        outcome: "success",
        detail: { reason: "signed_in_again" },
      });
    }
    await recordAudit(store, {
      workspaceId: user.workspaceId,
      actorId: user.id,
      action: "auth.login_succeeded",
      targetType: "session",
      targetId: session.id,
      outcome: "success",
    });
  } else {
    await recordAudit(store, {
      workspaceId: user.workspaceId,
      actorId: user.id,
      action: "auth.mfa_challenge_issued",
      targetType: "session",
      targetId: session.id,
      outcome: "pending",
    });
  }
  return { session, token, user, mfaRequired };
}

export async function verifyMfaLogin(
  store: Store,
  session: Session,
  code: string,
): Promise<{ session: Session; user: UserProfile }> {
  if (!session.pendingMfa) throw new CletusError(ErrorCodes.VALIDATION, "No MFA challenge is pending");
  if (isExpired(session.expiresAt)) throw new CletusError(ErrorCodes.APPROVAL_EXPIRED, "MFA challenge expired; sign in again", 401);
  const user = await store.get<UserProfile>("users", session.userId);
  if (!user || !user.mfaSecret) throw new CletusError(ErrorCodes.UNAUTHENTICATED, "MFA is not configured", 401);

  const totpOk = verifyTotp(user.mfaSecret, code);
  let recoveryUsed = false;
  if (!totpOk) {
    const hash = hashRecoveryCode(code);
    const remaining = (user.mfaRecoveryHashes || []).filter((h) => h !== hash);
    if (remaining.length !== (user.mfaRecoveryHashes || []).length) {
      recoveryUsed = true;
      await store.update<UserProfile>("users", user.id, { mfaRecoveryHashes: remaining, lastLoginAt: nowIso() });
    }
  }
  if (!totpOk && !recoveryUsed) {
    await recordAudit(store, {
      workspaceId: user.workspaceId,
      actorId: user.id,
      action: "auth.mfa_failed",
      outcome: "denied",
      policyDecision: "denied",
    });
    throw new CletusError(ErrorCodes.UNAUTHENTICATED, "Invalid authentication code", 401);
  }
  const updated = await store.update<Session>("sessions", session.id, {
    mfaVerified: true,
    pendingMfa: false,
    expiresAt: sessionExpiry(SESSION_TTL_HOURS),
  });
  await store.update<UserProfile>("users", user.id, { lastLoginAt: nowIso() });
  await recordAudit(store, {
    workspaceId: user.workspaceId,
    actorId: user.id,
    action: recoveryUsed ? "auth.mfa_recovery_used" : "auth.login_succeeded",
    targetType: "session",
    targetId: session.id,
    outcome: "success",
  });
  return { session: updated, user };
}

export async function resolveSession(store: Store, token: string): Promise<{ session: Session; user: UserProfile } | null> {
  if (!token) return null;
  const sessions = await store.list<Session>("sessions", { tokenHash: hashSessionToken(token) });
  const session = sessions.find((s) => !s.deletedAt);
  if (!session) return null;
  if (session.revokedAt) return null;
  if (isExpired(session.expiresAt)) return null;
  if (session.pendingMfa) return null;
  const user = await store.get<UserProfile>("users", session.userId);
  if (!user || user.deletedAt) return null;
  if (user.status !== "active") return null;
  return { session, user };
}

/** Resolve a pending-MFA session (used only by the MFA verification route). */
export async function resolvePendingSession(store: Store, token: string): Promise<Session | null> {
  if (!token) return null;
  const sessions = await store.list<Session>("sessions", { tokenHash: hashSessionToken(token) });
  const session = sessions.find((s) => !s.deletedAt && s.pendingMfa && !s.revokedAt);
  if (!session || isExpired(session.expiresAt)) return null;
  return session;
}

export async function logout(store: Store, sessionId: string, actorId: string, workspaceId: string): Promise<void> {
  await store.update<Session>("sessions", sessionId, { revokedAt: nowIso() });
  await recordAudit(store, { workspaceId, actorId, action: "auth.logout", targetType: "session", targetId: sessionId, outcome: "success" });
}

export async function revokeAllSessions(store: Store, userId: string, keepSessionId?: string): Promise<number> {
  const sessions = await store.list<Session>("sessions", { userId });
  let count = 0;
  for (const s of sessions) {
    if (s.revokedAt || s.id === keepSessionId) continue;
    await store.update<Session>("sessions", s.id, { revokedAt: nowIso() });
    count++;
  }
  return count;
}

export async function beginMfaSetup(store: Store, userId: string): Promise<{ secret: string; user: UserProfile }> {
  const user = await store.get<UserProfile>("users", userId);
  if (!user) throw new CletusError(ErrorCodes.NOT_FOUND, "User not found", 404);
  if (user.mfaEnabled) throw new CletusError(ErrorCodes.CONFLICT, "MFA is already enabled", 409);
  const secret = user.mfaSecret || generateTotpSecret();
  const updated = await store.update<UserProfile>("users", userId, { mfaSecret: secret });
  return { secret, user: updated };
}

export async function confirmMfaSetup(
  store: Store,
  userId: string,
  code: string,
): Promise<{ recoveryCodes: string[] }> {
  const user = await store.get<UserProfile>("users", userId);
  if (!user?.mfaSecret) throw new CletusError(ErrorCodes.VALIDATION, "Start MFA setup first");
  if (!verifyTotp(user.mfaSecret, code)) throw new CletusError(ErrorCodes.VALIDATION, "Invalid authentication code");
  const recoveryCodes = generateRecoveryCodes();
  await store.update<UserProfile>("users", userId, {
    mfaEnabled: true,
    mfaRecoveryHashes: recoveryCodes.map(hashRecoveryCode),
  });
  await recordAudit(store, {
    workspaceId: user.workspaceId,
    actorId: userId,
    action: "auth.mfa_enabled",
    targetType: "user",
    targetId: userId,
    outcome: "success",
  });
  return { recoveryCodes };
}

export async function disableMfa(store: Store, userId: string, code: string): Promise<void> {
  const user = await store.get<UserProfile>("users", userId);
  if (!user?.mfaSecret || !user.mfaEnabled) throw new CletusError(ErrorCodes.CONFLICT, "MFA is not enabled");
  const totpOk = verifyTotp(user.mfaSecret, code);
  const recoveryHash = hashRecoveryCode(code);
  const recoveryOk = (user.mfaRecoveryHashes || []).includes(recoveryHash);
  if (!totpOk && !recoveryOk) throw new CletusError(ErrorCodes.UNAUTHENTICATED, "Invalid authentication code", 401);
  await store.update<UserProfile>("users", userId, { mfaEnabled: false, mfaSecret: null, mfaRecoveryHashes: [] });
  await recordAudit(store, {
    workspaceId: user.workspaceId,
    actorId: userId,
    action: "auth.mfa_disabled",
    targetType: "user",
    targetId: userId,
    outcome: "success",
  });
}

export async function updateProfile(
  store: Store,
  userId: string,
  patch: { displayName?: string; language?: "en" | "es"; timezone?: string },
): Promise<UserProfile> {
  const clean: Record<string, unknown> = {};
  if (patch.displayName && patch.displayName.trim()) clean.displayName = patch.displayName.trim().slice(0, 120);
  if (patch.language === "en" || patch.language === "es") clean.language = patch.language;
  if (patch.timezone && patch.timezone.length <= 64) clean.timezone = patch.timezone;
  return store.update<UserProfile>("users", userId, clean);
}

export function issueInviteToken(): { token: string; tokenHash: string } {
  const token = randomToken(24);
  return { token, tokenHash: hashSessionToken(token) };
}
