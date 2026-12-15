import { NextResponse } from "next/server";
import {
  createScheduledTask,
  deliverDueNotifications,
  getNotificationPreferences,
  Permission,
  processReminders,
  updateScheduledTask,
} from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Create a scheduled task/reminder (with recurrence, priority, due date, optional project/delegation). */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.TASKS_WRITE);
  const body = await readJson<{
    title?: string;
    goal?: string;
    dueAt?: string | null;
    priority?: "low" | "normal" | "high";
    recurrence?: "none" | "daily" | "weekly" | "monthly";
    projectId?: string | null;
    kind?: "task" | "reminder";
    assigneeId?: string;
  }>(req);
  if (!body.title) return NextResponse.json({ error: { code: "validation_error", message: "title is required" } }, { status: 400 });
  const task = await createScheduledTask(getStore(), actor, {
    title: body.title,
    goal: body.goal,
    dueAt: body.dueAt ?? null,
    priority: body.priority,
    recurrence: body.recurrence ?? null,
    projectId: body.projectId ?? null,
    kind: body.kind,
    assigneeId: body.assigneeId ?? null,
  });
  return NextResponse.json({ ok: true, task });
});

/** Manually run the reminder scheduler tick (demo mode convenience; production uses /api/cron/tick). */
export const PUT = withApi(async () => {
  await requirePermission(Permission.TASKS_READ);
  const store = getStore();
  const now = new Date();
  const result = await processReminders(store, { now });
  const delivered = await deliverDueNotifications(store, { now });
  return NextResponse.json({ ok: true, ...result, deliveredNow: delivered.delivered });
});
