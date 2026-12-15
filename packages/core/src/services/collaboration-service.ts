import { CletusError, ErrorCodes } from "../errors";
import { nowIso } from "../ids";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission, type ProjectMember, type Task, type WorkspaceMember } from "../types";
import { recordAudit } from "./audit-service";

/**
 * Phase 9 — Collaboration controls: review/approval roles on delegated work.
 * A task can name a reviewer (a member of the task's project, or the workspace owner). The reviewer can
 * approve or request changes before the owner marks the task done; reviewers never gain new permissions.
 */

export type ReviewStatus = "none" | "pending_review" | "approved" | "changes_requested";

export interface ReviewableTask extends Task {
  reviewerId?: string | null;
  reviewStatus?: ReviewStatus;
  reviewNote?: string | null;
  reviewedAt?: string | null;
}

export async function assignReviewer(
  store: Store,
  actor: { id: string; workspaceId: string; role: string; permissions: string[] },
  taskId: string,
  reviewerId: string,
): Promise<ReviewableTask> {
  const task = await store.get<ReviewableTask>("tasks", taskId);
  if (!task || task.deletedAt || task.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Task not found", 404);
  const isOwner = actor.role === "owner";
  if (!isOwner && task.ownerId !== actor.id) throw new CletusError(ErrorCodes.FORBIDDEN, "Only the task owner or workspace owner can assign a reviewer", 403);

  // Reviewer must be an active workspace member; if the task is in a project, they must be a project member too.
  const member = (await store.list<WorkspaceMember>("workspace_members", { workspaceId: actor.workspaceId, userId: reviewerId })).find((m) => !m.deletedAt && m.status === "active");
  if (!member) throw new CletusError(ErrorCodes.VALIDATION, "Reviewer must be an active workspace member");
  if (task.projectId) {
    const pm = (await store.list<ProjectMember>("project_members", { projectId: task.projectId, userId: reviewerId })).find((m) => !m.deletedAt);
    if (!pm && !isOwner) throw new CletusError(ErrorCodes.VALIDATION, "Reviewer must be a member of the task's project");
  }
  const updated = await store.update<ReviewableTask>("tasks", taskId, {
    reviewerId, reviewStatus: "pending_review", reviewNote: null, reviewedAt: null, updatedAt: nowIso(),
  });
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: "task.reviewer_assigned", targetType: "task", targetId: taskId,
    policyDecision: "allowed", outcome: "success", detail: { reviewerId },
  });
  return updated;
}

export async function submitReview(
  store: Store,
  actor: { id: string; workspaceId: string; role: string; permissions: string[] },
  taskId: string,
  decision: "approved" | "changes_requested",
  note?: string,
): Promise<ReviewableTask> {
  if (!decision || !["approved", "changes_requested"].includes(decision)) throw new CletusError(ErrorCodes.VALIDATION, "decision must be approved or changes_requested");
  const task = await store.get<ReviewableTask>("tasks", taskId);
  if (!task || task.deletedAt || task.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Task not found", 404);
  if (task.reviewerId !== actor.id && actor.role !== "owner") throw new CletusError(ErrorCodes.FORBIDDEN, "Only the assigned reviewer can review this task", 403);
  const updated = await store.update<ReviewableTask>("tasks", taskId, {
    reviewStatus: decision, reviewNote: (note || "").slice(0, 1000) || null, reviewedAt: nowIso(), updatedAt: nowIso(),
  });
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: `task.review_${decision}`, targetType: "task", targetId: taskId,
    policyDecision: "allowed", outcome: "success", detail: { reviewerId: task.reviewerId, note: (note || "").slice(0, 120) },
  });
  return updated;
}

/** Tasks waiting on the actor's review (or assigned to them), for the review queue. */
export async function listReviewQueue(
  store: Store,
  actor: { id: string; workspaceId: string; role: string; permissions: string[] },
): Promise<ReviewableTask[]> {
  if (!can(actor as never, Permission.TASKS_READ)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to read tasks", 403);
  const tasks = await store.list<ReviewableTask>("tasks", { workspaceId: actor.workspaceId });
  return tasks
    .filter((t) => !t.deletedAt && (t.reviewerId === actor.id || (t.reviewStatus === "pending_review" && actor.role === "owner")))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}
