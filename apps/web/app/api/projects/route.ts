import { NextResponse } from "next/server";
import { createProject, listProjectsForActor, type Project } from "@cletus/core";
import { parseGithubRepo } from "@/lib/projects/github";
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
  const body = await readJson<{ name?: string; description?: string; memberIds?: string[]; projectKind?: string; githubRepoUrl?: unknown }>(req);
  if (!body.name) return NextResponse.json({ error: { code: "validation_error", message: "Project name is required" } }, { status: 400 });
  const githubRepoUrl = body.projectKind === "software" ? parseGithubRepo(body.githubRepoUrl).url : null;
  const store = getStore();
  let project = await createProject(store, actor, { name: body.name, description: body.description, memberIds: body.memberIds });
  if (body.projectKind === "software") project = await store.update<Project & { projectKind: string; githubRepoUrl: string | null }>("projects", project.id, { projectKind: "software", githubRepoUrl });
  return NextResponse.json({ ok: true, project });
});
