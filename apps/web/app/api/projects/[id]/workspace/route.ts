import { setProjectMonitoring } from "@/lib/projects/monitoring";
import { NextResponse } from "next/server";
import { Permission } from "@cletus/core";
import { appSecret } from "@/lib/env";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { addProjectNote, attachProjectDocument, addProjectTask, configureProject, listSupervisorTurns, sendSupervisorTurn, projectWorkspace } from "@/lib/projects/workspace";

export const dynamic = "force-dynamic";
export const GET = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.PROJECTS_READ);
  const store = getStore();
  const board = await projectWorkspace(store, actor, params.id);
  const checkins = (await store.list("notifications", { userId: actor.id, projectId: params.id }))
    .filter((n) => !n.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const turns = await listSupervisorTurns(store, actor, params.id);
  return NextResponse.json({ ...board, latestCheckin: checkins[0] || null, turns });
});
export const POST = withApi(async (req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.PROJECTS_READ);
  const body = await readJson<{ action?: string; content?: unknown; title?: unknown; history?: unknown; language?: string; kind?: unknown; repoUrl?: unknown; includeRepository?: boolean; fileId?: unknown; enabled?: unknown; github?: unknown; branch?: unknown }>(req);
  const store = getStore();
  if (body.action === "monitoring") return NextResponse.json({ ok: true, project: await setProjectMonitoring(store, actor, params.id, body.enabled, body.github) });
  if (body.action === "configure") return NextResponse.json({ ok: true, project: await configureProject(store, actor, params.id, body.kind, body.repoUrl) });
  if (body.action === "document") return NextResponse.json({ ok: true, note: await attachProjectDocument(store, actor, params.id, body.fileId) });
  if (body.action === "note") return NextResponse.json({ ok: true, note: await addProjectNote(store, actor, params.id, body.content) });
  if (body.action === "task") return NextResponse.json({ ok: true, ...(await addProjectTask(store, actor, params.id, body.title)) });
  if (body.action === "supervise") return NextResponse.json({ ok: true, turn: await sendSupervisorTurn(store, actor, params.id, body.content, body.language === "es" ? "es" : "en", {}, body.includeRepository === true ? { secret: appSecret(), branch: body.branch } : undefined) });
  return NextResponse.json({ error: { code: "validation_error", message: "Unsupported action" } }, { status: 400 });
});
