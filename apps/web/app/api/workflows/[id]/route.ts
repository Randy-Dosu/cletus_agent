import { NextResponse } from "next/server";
import { Permission, resumeWorkflow } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Resume a paused workflow run (after a checkpoint, approval or interruption). */
export const POST = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.TASKS_WRITE);
  const out = await resumeWorkflow(getStore(), actor, params.id);
  return NextResponse.json({ ok: true, run: out.run, status: out.result.status, task: out.result.task, steps: out.result.steps });
});
