import { NextResponse } from "next/server";
import { cancelTask, listSteps, Permission, updateScheduledTask, type Task } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.TASKS_READ);
  const store = getStore();
  const task = await store.get<Task>("tasks", params.id);
  if (!task || task.deletedAt || task.workspaceId !== actor.workspaceId) {
    return NextResponse.json({ error: { code: "not_found", message: "Task not found" } }, { status: 404 });
  }
  if (task.ownerId !== actor.id && actor.role !== "owner" && !task.projectId) {
    return NextResponse.json({ error: { code: "forbidden", message: "Task is private to its owner" } }, { status: 403 });
  }
  const steps = await listSteps(store, task.id);
  const approvals = await store.list("approvals", { taskId: task.id });
  return NextResponse.json({ task, steps, approvals: approvals.filter((a) => !a.deletedAt) });
});

export const PATCH = withApi(async (req, _ctx, params) => {
  const { actor } = await requireAuth();
  const store = getStore();
  const body = await readJson<Record<string, unknown>>(req).catch(() => ({} as Record<string, unknown>));
  if (body.cancel) {
    const task = await cancelTask(store, actor, params.id);
    return NextResponse.json({ ok: true, task });
  }
  const allowedKeys = ["status", "priority", "title", "goal", "dueAt", "assigneeId", "recurrence"] as const;
  const patch: Record<string, unknown> = {};
  for (const k of allowedKeys) if (k in body) patch[k] = body[k];
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: { code: "validation_error", message: "Unsupported update" } }, { status: 400 });
  }
  const task = await updateScheduledTask(store, actor, params.id, patch as never);
  return NextResponse.json({ ok: true, task });
});

export const POST = withApi(async (req, _ctx, params) => {
  // Action endpoint: { action: "approve" | "reject" | "cancel" | "run" }
  const { actor } = await requirePermission(Permission.TASKS_WRITE);
  const store = getStore();
  const body = await readJson<{ action?: string; approvalId?: string }>(req);
  if (body.action === "cancel") {
    const task = await cancelTask(store, actor, params.id);
    return NextResponse.json({ ok: true, task });
  }
  return NextResponse.json({ error: { code: "validation_error", message: "Unsupported action" } }, { status: 400 });
});
