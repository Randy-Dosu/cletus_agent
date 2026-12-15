import { NextResponse } from "next/server";
import { Permission, assignReviewer, listReviewQueue, submitReview } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Review queue: tasks where the caller is the reviewer (owner sees all pending reviews). */
export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.TASKS_READ);
  const queue = await listReviewQueue(getStore(), actor);
  return NextResponse.json({ queue });
});

/** Assign a reviewer: { action: "assign", taskId, reviewerId } */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.TASKS_WRITE);
  const body = await readJson<{ action?: string; taskId?: string; reviewerId?: string; decision?: "approved" | "changes_requested"; note?: string }>(req);
  if (!body.taskId) return NextResponse.json({ error: { code: "validation_error", message: "taskId is required" } }, { status: 400 });
  if (body.action === "assign") {
    if (!body.reviewerId) return NextResponse.json({ error: { code: "validation_error", message: "reviewerId is required" } }, { status: 400 });
    const task = await assignReviewer(getStore(), actor, body.taskId, body.reviewerId);
    return NextResponse.json({ ok: true, task });
  }
  if (body.action === "submit") {
    const task = await submitReview(getStore(), actor, body.taskId, body.decision as "approved" | "changes_requested", body.note);
    return NextResponse.json({ ok: true, task });
  }
  return NextResponse.json({ error: { code: "validation_error", message: "Unknown action" } }, { status: 400 });
});
