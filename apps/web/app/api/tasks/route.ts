import { NextResponse } from "next/server";
import { createTask, enqueueJob, Permission, type Task } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.TASKS_READ);
  const store = getStore();
  const tasks = (await store.list("tasks", { workspaceId: actor.workspaceId })).filter((t) => !t.deletedAt);
  return NextResponse.json({ tasks });
});

export const POST = withApi(async (req) => {
  const { actor, user } = await requirePermission(Permission.TASKS_WRITE);
  const body = await readJson<{ title?: string; goal?: string; execute?: boolean; dueAt?: string; priority?: "low" | "normal" | "high"; kind?: string; conversationId?: string | null }>(req);
  if (!body.title || !body.goal) {
    return NextResponse.json({ error: { code: "validation_error", message: "title and goal are required" } }, { status: 400 });
  }
  const store = getStore();
  const { task, steps } = await createTask(store, actor, {
    title: body.title,
    goal: body.goal,
    language: user.language,
    conversationId: body.conversationId ?? null,
  });
  if (body.dueAt) await store.update<Task>("tasks", task.id, { dueAt: body.dueAt });
  if (body.priority) await store.update<Task>("tasks", task.id, { priority: body.priority });

  let jobId: string | null = null;
  if (body.execute !== false) {
    const job = await enqueueJob(store, {
      type: "task.run",
      workspaceId: actor.workspaceId,
      ownerId: actor.id,
      payload: { taskId: task.id, actorId: actor.id },
      idempotencyKey: `task.run:${task.id}`,
    });
    jobId = job.id;
    await store.update<Task>("tasks", task.id, { status: "queued" });
  }
  return NextResponse.json({ ok: true, task: { ...task, status: body.execute === false ? "planned" : "queued" }, steps, jobId });
});
