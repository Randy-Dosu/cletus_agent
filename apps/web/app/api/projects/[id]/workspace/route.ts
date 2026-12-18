import { NextResponse } from "next/server";
import { Permission } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { addProjectNote, addProjectTask, projectSupervisor, projectWorkspace } from "@/lib/projects/workspace";

export const dynamic = "force-dynamic";
export const GET = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.PROJECTS_READ);
  return NextResponse.json(await projectWorkspace(getStore(), actor, params.id));
});
export const POST = withApi(async (req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.PROJECTS_READ);
  const body = await readJson<{ action?: string; content?: unknown; title?: unknown; history?: unknown; language?: string }>(req);
  const store = getStore();
  if (body.action === "note") return NextResponse.json({ ok: true, note: await addProjectNote(store, actor, params.id, body.content) });
  if (body.action === "task") return NextResponse.json({ ok: true, ...(await addProjectTask(store, actor, params.id, body.title)) });
  if (body.action === "supervise") return NextResponse.json({ ok: true, answer: await projectSupervisor(store, actor, params.id, body.content, body.history ?? [], body.language === "es" ? "es" : "en") });
  return NextResponse.json({ error: { code: "validation_error", message: "Unsupported action" } }, { status: 400 });
});
