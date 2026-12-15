import { NextResponse } from "next/server";
import { Permission, listWorkflowRuns, listWorkflowTemplates, startWorkflow } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.TASKS_READ);
  const store = getStore();
  return NextResponse.json({
    templates: await listWorkflowTemplates(store, actor),
    runs: await listWorkflowRuns(store, actor),
  });
});

/** POST { templateId, goal, variables?, dryRun?, projectId? } */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.TASKS_WRITE);
  const body = await readJson<{ templateId?: string; goal?: string; variables?: Record<string, string>; dryRun?: boolean; projectId?: string | null }>(req);
  if (!body.templateId || !body.goal) return NextResponse.json({ error: { code: "validation_error", message: "templateId and goal are required" } }, { status: 400 });
  const out = await startWorkflow(getStore(), actor, {
    templateId: body.templateId, goal: body.goal, variables: body.variables, dryRun: Boolean(body.dryRun), projectId: body.projectId ?? null,
  });
  return NextResponse.json({ ok: true, ...out });
});
