import { NextResponse } from "next/server";
import { createProject, listProjectsForActor } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requireAuth();
  const projects = await listProjectsForActor(getStore(), actor);
  return NextResponse.json({ projects });
});

export const POST = withApi(async (req) => {
  const { actor } = await requireAuth();
  const body = await readJson<{ name?: string; description?: string; memberIds?: string[] }>(req);
  if (!body.name) return NextResponse.json({ error: { code: "validation_error", message: "Project name is required" } }, { status: 400 });
  const project = await createProject(getStore(), actor, { name: body.name, description: body.description, memberIds: body.memberIds });
  return NextResponse.json({ ok: true, project });
});
