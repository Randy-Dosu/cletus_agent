import { NextResponse } from "next/server";
import { Permission } from "@cletus/core";
import { appSecret } from "@/lib/env";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { addProjectNote, addProjectTask, configureProject, projectSupervisor, projectWorkspace } from "@/lib/projects/workspace";

export const dynamic = "force-dynamic";
export const GET = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.PROJECTS_READ);
  return NextResponse.json(await projectWorkspace(getStore(), actor, params.id));
});
export const POST = withApi(async (req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.PROJECTS_READ);
  const body = await readJson<{ action?: string; content?: unknown; title?: unknown; history?: unknown; language?: string; kind?: unknown; repoUrl?: unknown; includeRepository?: boolean }>(req);
  const store = getStore();
  if (body.action === "configure") return NextResponse.json({ ok: true, project: await configureProject(store, actor, params.id, body.kind, body.repoUrl) });
  if (body.action === "note") return NextResponse.json({ ok: true, note: await addProjectNote(store, actor, params.id, body.content) });
  if (body.action === "task") return NextResponse.json({ ok: true, ...(await addProjectTask(store, actor, params.id, body.title)) });
  if (body.action === "supervise") return NextResponse.json({ ok: true, answer: await projectSupervisor(store, actor, params.id, body.content, body.history ?? [], body.language === "es" ? "es" : "en", {}, body.includeRepository === true ? { secret: appSecret() } : undefined) });
  return NextResponse.json({ error: { code: "validation_error", message: "Unsupported action" } }, { status: 400 });
});
