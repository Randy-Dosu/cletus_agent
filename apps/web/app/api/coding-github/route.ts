import { NextResponse } from "next/server";
import { Permission, getConnectorAccessToken, listGithubRepos, newId, recordAudit, registerIncomingFile, validateUpload } from "@cletus/core";
import { appSecret } from "@/lib/env";
import { deleteObject, objectKey, putObject } from "@/lib/file-storage";
import { fetchGithubSnapshot, validGithubRepo } from "@/lib/github-project";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.GITHUB_READ);
  if (actor.role !== "owner") return NextResponse.json({ error: { message: "Only the workspace owner can import repositories" } }, { status: 403 });
  return NextResponse.json({ repos: await listGithubRepos(getStore(), actor, appSecret()) });
});

export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.GITHUB_READ);
  await requirePermission(Permission.FILES_WRITE);
  if (actor.role !== "owner") return NextResponse.json({ error: { message: "Only the workspace owner can import repositories" } }, { status: 403 });
  const origin = req.headers.get("origin"), host = req.headers.get("host");
  try { if (!origin || !host || new URL(origin).host !== host || req.headers.get("sec-fetch-site") === "cross-site") throw new Error(); }
  catch { return NextResponse.json({ error: { message: "Same-origin request required" } }, { status: 403 }); }
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ error: { message: "JSON required" } }, { status: 415 });
  const reader = req.body?.getReader(); if (!reader) return NextResponse.json({ error: { message: "Request body required" } }, { status: 400 });
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 2048) { await reader.cancel(); return NextResponse.json({ error: { message: "Request too large" } }, { status: 413 }); } chunks.push(value); }
  let body: { repo?: unknown };
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return NextResponse.json({ error: { message: "Invalid JSON" } }, { status: 400 }); }
  if (!body || typeof body.repo !== "string" || !validGithubRepo(body.repo)) return NextResponse.json({ error: { message: "Enter a repository as owner/name" } }, { status: 400 });
  const store = getStore(); const access = await getConnectorAccessToken(store, actor.workspaceId, "github", appSecret());
  if (!access) return NextResponse.json({ error: { message: "Connect GitHub in Integrations first" } }, { status: 409 });
  const { sha, zip } = await fetchGithubSnapshot(body.repo, access.token);
  const filename = `${body.repo.replace("/", "-")}-${sha.slice(0, 12)}.zip`;
  const validation = validateUpload(filename, zip.length, zip);
  if (!validation.ok || validation.mime !== "application/zip") return NextResponse.json({ error: { message: "Invalid repository archive" } }, { status: 400 });
  const id = newId("fil"); const key = objectKey(actor.workspaceId, actor.id, id, filename);
  await putObject(key, zip);
  let record;
  try {
    record = await registerIncomingFile(store, actor, { id, filename, mime: validation.mime, size: zip.length, kind: "archive", storagePath: key, retained: true, firstBytes: zip.subarray(0, 2048) });
  } catch (err) { await deleteObject(key); throw err; }
  await recordAudit(store, { workspaceId: actor.workspaceId, actorId: actor.id, action: "coding.github_imported", targetType: "file", targetId: id, outcome: "success", detail: { repo: body.repo, commit: sha } });
  return NextResponse.json({ ok: true, file: { id: record.id, filename: record.filename }, repo: body.repo, commit: sha });
});
