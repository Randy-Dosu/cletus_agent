import { CletusError, ErrorCodes } from "../errors";
import { nowIso } from "../ids";
import type { Store } from "../store";
import { ALL_COLLECTIONS, type Collection } from "../store";
import type { UserProfile, WorkspaceMember } from "../types";
import { recordAudit } from "./audit-service";
import { revokeAllSessions } from "./auth-service";

/** Days between a deletion request and the permanent removal of personal data (design spec: Settings → Delete account). */
export const ACCOUNT_DELETION_GRACE_DAYS = 30;

export interface AccountDeletionState {
  scheduledFor: string;
  cancelsOnSignIn: true;
}

/**
 * Schedule account deletion. Personal data is removed after a 30-day grace period;
 * signing in again before then cancels the request. Requires typing the account email to confirm.
 */
export async function scheduleAccountDeletion(
  store: Store,
  actor: { id: string; workspaceId: string },
  input: { confirmEmail: string },
): Promise<AccountDeletionState> {
  const user = await store.get<UserProfile>("users", actor.id);
  if (!user || user.deletedAt) throw new CletusError(ErrorCodes.NOT_FOUND, "User not found", 404);
  if (!input.confirmEmail || input.confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
    throw new CletusError(ErrorCodes.VALIDATION, "Type your account email to confirm deletion");
  }
  const scheduledFor = new Date(Date.now() + ACCOUNT_DELETION_GRACE_DAYS * 86400_000).toISOString();
  await store.update<UserProfile>("users", user.id, { deletionScheduledAt: scheduledFor });
  await recordAudit(store, {
    workspaceId: user.workspaceId,
    actorId: user.id,
    action: "account.deletion_scheduled",
    targetType: "user",
    targetId: user.id,
    outcome: "pending",
    detail: { scheduledFor },
  });
  return { scheduledFor, cancelsOnSignIn: true };
}

/** Cancel a pending deletion (called when the user signs in again or clicks Cancel). */
export async function cancelAccountDeletion(store: Store, userId: string): Promise<UserProfile | null> {
  const user = await store.get<UserProfile>("users", userId);
  if (!user || user.deletedAt || !user.deletionScheduledAt) return user;
  const updated = await store.update<UserProfile>("users", userId, { deletionScheduledAt: null });
  await recordAudit(store, {
    workspaceId: user.workspaceId,
    actorId: user.id,
    action: "account.deletion_cancelled",
    targetType: "user",
    targetId: user.id,
    outcome: "success",
  });
  return updated;
}

const PRIVATE_COLLECTIONS: Collection[] = [
  "conversations",
  "messages",
  "tasks",
  "task_steps",
  "approvals",
  "files",
  "file_chunks",
  "memory_items",
  "voice_assets",
  "notifications",
  "projects",
  "project_members",
  "dev_actions",
  "decision_reports",
  "prep_quizzes",
  "prep_attempts",
  "prep_activity",
];

/**
 * Remove accounts whose 30-day grace period has elapsed: soft-delete the user, revoke sessions,
 * revoke the workspace membership and soft-delete personal data owned by the user.
 * Idempotent; returns the number of accounts processed.
 */
export async function processScheduledDeletions(
  store: Store,
  opts: { now?: Date } = {},
): Promise<{ processed: number; deletedRecords: number }> {
  const nowMs = (opts.now ?? new Date()).getTime();
  const users = await store.list<UserProfile>("users");
  const due = users.filter((u) => !u.deletedAt && u.deletionScheduledAt && Date.parse(u.deletionScheduledAt) <= nowMs);
  let deletedRecords = 0;
  for (const user of due) {
    const ts = nowIso();
    await revokeAllSessions(store, user.id).catch(() => 0);
    const members = await store.list<WorkspaceMember>("workspace_members", { userId: user.id });
    for (const m of members) {
      if (!m.deletedAt) {
        await store.update<WorkspaceMember>("workspace_members", m.id, { status: "revoked", deletedAt: ts });
      }
    }
    for (const collection of PRIVATE_COLLECTIONS) {
      if (!ALL_COLLECTIONS.includes(collection)) continue;
      const rows = await store.list(collection, { ownerId: user.id });
      for (const row of rows) {
        if (!row.deletedAt) {
          await store.update(collection, row.id, { deletedAt: ts });
          deletedRecords++;
        }
      }
    }
    await store.update<UserProfile>("users", user.id, { status: "revoked", deletedAt: ts, deletionScheduledAt: null });
    await recordAudit(store, {
      workspaceId: user.workspaceId,
      actorId: null,
      actorType: "system",
      action: "account.deleted",
      targetType: "user",
      targetId: user.id,
      outcome: "success",
    });
  }
  return { processed: due.length, deletedRecords };
}
