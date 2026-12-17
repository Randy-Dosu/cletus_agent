import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { Permission, approveApproval, consumeApproval, createApproval, getConnectorAccessToken, hasRestrictedSecret, recordAudit, type Approval } from "@cletus/core";
import { appSecret } from "@/lib/env";
import { parseGithubRepo, prepareGithubFileChange, validGithubFilePath, writeGithubFile } from "@/lib/github-project";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const digest = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const bad = (message: string, status = 400) => NextResponse.json({ error: { message } }, { status });

export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.GITHUB_WRITE);
  await requirePermission(Permission.LLM_APPROVE);
  if (actor.role !== "owner") return bad("Only the workspace owner can write to GitHub", 403);
  const origin = req.headers.get("origin"), host = req.headers.get("host");
  try { if (!origin || !host || new URL(origin).host !== host || req.headers.get("sec-fetch-site") === "cross-site") throw new Error(); } catch { return bad("Same-origin request required", 403); }
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return bad("JSON required", 415);
  const reader = req.body?.getReader(); if (!reader) return bad("Request body required");
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 100_000) { await reader.cancel(); return bad("Request too large", 413); } chunks.push(value); }
  let body: { action?: unknown; repo?: unknown; path?: unknown; commit?: unknown; content?: unknown; approvalId?: unknown; actionHash?: unknown };
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return bad("Invalid JSON"); }
  if (!body || typeof body.content !== "string" || Buffer.byteLength(body.content) > 12_000 || body.content.includes("\0")) return bad("File contents must be text of at most 12 KB");
  if (hasRestrictedSecret(body.content)) return bad("Remove detected secrets from the file before sending it to GitHub.");
  const store = getStore(); const secret = appSecret();
  if (body.action === "prepare") {
    const repo = typeof body.repo === "string" ? parseGithubRepo(body.repo) : null;
    if (!repo || typeof body.path !== "string" || !validGithubFilePath(body.path) || typeof body.commit !== "string" || !/^[a-f0-9]{40}$/i.test(body.commit)) return bad("Invalid repository, file path or imported commit");
    const access = await getConnectorAccessToken(store, actor.workspaceId, "github", secret);
    if (!access) return bad("Connect GitHub in Integrations first", 409);
    const target = await prepareGithubFileChange({ repo, path: body.path, commit: body.commit }, access.token);
    const data = Buffer.from(body.content, "utf8");
    const newBlob = createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
    if (newBlob === target.blob) return bad("The file is unchanged");
    const payload = { repo, path: body.path, branch: target.branch, baseCommit: body.commit, blob: target.blob, contentHash: digest(body.content) };
    const approval = await createApproval(store, secret, { workspaceId: actor.workspaceId, requesterId: actor.id, kind: "tool_call", purpose: "coding.github_file_write", provider: "github", model: null, riskLevel: "high", classification: "sensitive", categories: ["external_write", "github"], sourceItems: [], preview: `Update ${repo}/${body.path} on ${target.branch}. Review the complete replacement in the editor before confirming.`, payload });
    return NextResponse.json({ ok: true, approvalId: approval.id, actionHash: approval.actionHash, repo, path: body.path, branch: target.branch, baseCommit: body.commit });
  }
  if (body.action === "confirm") {
    if (typeof body.approvalId !== "string" || typeof body.actionHash !== "string") return bad("Review the change before confirming");
    const approval = await store.get<Approval>("approvals", body.approvalId);
    if (!approval || approval.deletedAt || approval.workspaceId !== actor.workspaceId || approval.requesterId !== actor.id || approval.purpose !== "coding.github_file_write") return bad("Approval not found", 404);
    const p = approval.payload;
    if (typeof p.repo !== "string" || typeof p.path !== "string" || typeof p.branch !== "string" || typeof p.blob !== "string" || p.contentHash !== digest(body.content) || body.actionHash !== approval.actionHash) return bad("The change no longer matches the reviewed content", 409);
    const access = await getConnectorAccessToken(store, actor.workspaceId, "github", secret);
    if (!access) return bad("Connect GitHub in Integrations first", 409);
    await approveApproval(store, secret, approval.id, actor.id, { expectedHash: body.actionHash });
    await consumeApproval(store, secret, approval.id, actor.id, { purpose: "coding.github_file_write", provider: "github", payload: p });
    const result = await writeGithubFile({ repo: p.repo, path: p.path, branch: p.branch, blob: p.blob, content: body.content }, access.token);
    await recordAudit(store, { workspaceId: actor.workspaceId, actorId: actor.id, action: "coding.github_file_written", targetType: "approval", targetId: approval.id, outcome: "success", detail: { repo: p.repo, path: p.path, branch: p.branch, commit: result.commit } });
    return NextResponse.json({ ok: true, ...result, repo: p.repo, branch: p.branch, path: p.path });
  }
  return bad("Unknown action");
});
