import { NextResponse } from "next/server";
import { getFileForActor, recordAudit } from "@cletus/core";
import { getStore } from "@/lib/store";
import { getObject } from "@/lib/file-storage";
import { requirePermission } from "@/lib/session";
import { withApi } from "@/lib/http";
import { runUploadedProjectTests, type ProjectTestCommand } from "@/lib/coding-sandbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

export const POST = withApi(async (req) => {
  const { actor } = await requirePermission("chat.use");
  await requirePermission("files.read");
  if (actor.role !== "owner") return NextResponse.json({ error: { message: "Only the workspace owner can run project tests" } }, { status: 403 });
  const origin = req.headers.get("origin"), host = req.headers.get("host");
  try { if (!origin || !host || new URL(origin).host !== host || req.headers.get("sec-fetch-site") === "cross-site") throw new Error(); }
  catch { return NextResponse.json({ error: { message: "Same-origin request required" } }, { status: 403 }); }
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ error: { message: "JSON required" } }, { status: 415 });
  const reader = req.body?.getReader();
  if (!reader) return NextResponse.json({ error: { message: "Request body required" } }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 100000) { await reader.cancel(); return NextResponse.json({ error: { message: "Request too large" } }, { status: 413 }); }
    chunks.push(value);
  }
  let body: { fileId?: unknown; test?: unknown; filePath?: unknown; content?: unknown; command?: unknown };
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { return NextResponse.json({ error: { message: "Invalid JSON" } }, { status: 400 }); }
  if (!body || typeof body.fileId !== "string" || !/^fil_[a-zA-Z0-9_-]{1,100}$/.test(body.fileId) || !["node-test", "npm-test", "python-unittest", "list", "read", "edit", "command"].includes(body.test as string)) {
    return NextResponse.json({ error: { message: "Select an uploaded ZIP and test command" } }, { status: 400 });
  }
  if ((body.test === "read" || body.test === "edit") && (typeof body.filePath !== "string" || !body.filePath || body.filePath.length > 240 || body.filePath.startsWith("/") || body.filePath.includes("\\") || body.filePath.split("/").some((p) => p === ".." || p === "."))) return NextResponse.json({ error: { message: "Invalid project file path" } }, { status: 400 });
  if (body.test === "edit" && (typeof body.content !== "string" || Buffer.byteLength(body.content, "utf8") > 12000 || body.content.includes("\0"))) return NextResponse.json({ error: { message: "Replacement must be text up to 12 KB" } }, { status: 400 });
  if (body.test === "command" && (typeof body.command !== "string" || !body.command.trim() || Buffer.byteLength(body.command, "utf8") > 2000 || body.command.includes("\0"))) return NextResponse.json({ error: { message: "Command must be up to 2 KB" } }, { status: 400 });
  const store = getStore();
  const file = await getFileForActor(store, actor, body.fileId);
  if (file.workspaceId !== actor.workspaceId || file.ownerId !== actor.id) return NextResponse.json({ error: { message: "File not found" } }, { status: 404 });
  if (file.kind !== "archive" || file.mime !== "application/zip" || file.scanStatus === "rejected" || file.size > 10 * 1024 * 1024) return NextResponse.json({ error: { message: "Choose an accepted ZIP of up to 10 MB" } }, { status: 400 });
  const zip = await getObject(file.storagePath);
  if (!zip) return NextResponse.json({ error: { message: "Project file is unavailable" } }, { status: 404 });
  if (zip.length !== file.size || zip.length < 4 || zip.readUInt32LE(0) !== 0x04034b50) return NextResponse.json({ error: { message: "Invalid ZIP" } }, { status: 400 });
  await recordAudit(store, { workspaceId: actor.workspaceId, actorId: actor.id, action: "coding.project_test_started", targetType: "file", targetId: file.id, policyDecision: "allowed", outcome: "success", detail: { test: body.test } });
  try {
    const result = await runUploadedProjectTests(zip, body.test as ProjectTestCommand, typeof body.filePath === "string" ? body.filePath : undefined, { content: typeof body.content === "string" ? body.content : undefined, command: typeof body.command === "string" ? body.command : undefined });
    return NextResponse.json({ ok: true, ...result });
  } catch {
    return NextResponse.json({ error: { message: "Sandbox unavailable or the run timed out. Check Vercel Sandbox access and try again." } }, { status: 503 });
  }
});
