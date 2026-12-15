import { NextResponse } from "next/server";
import { DEV_COMMAND_ALLOWLIST, Permission, executeApprovedDevAction, listDevActions, proposeDevAction, summarizeDiff } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { appSecret } from "@/lib/env";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.TASKS_READ);
  return NextResponse.json({ allowlist: DEV_COMMAND_ALLOWLIST, actions: await listDevActions(getStore(), actor) });
});

/**
 * POST { action: "propose", repo, branch?, command, kind? } → allowlisted tests are recorded as suggested;
 *      install/push/deploy create an exact approval request.
 * POST { action: "execute", approvalId } → execute an approved high-impact dev action.
 * POST { action: "diff-summary", diff } → summarize a unified diff.
 */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.TASKS_WRITE);
  const body = await readJson<{ action?: string; repo?: string; branch?: string; command?: string; kind?: "test" | "install" | "push" | "deploy"; approvalId?: string; diff?: string }>(req);
  if (body.action === "diff-summary") {
    return NextResponse.json({ ok: true, summary: summarizeDiff(body.diff || "") });
  }
  if (body.action === "propose") {
    if (!body.repo || !body.command) return NextResponse.json({ error: { code: "validation_error", message: "repo and command are required" } }, { status: 400 });
    const out = await proposeDevAction(getStore(), actor, appSecret(), { repo: body.repo, branch: body.branch, command: body.command, kind: body.kind });
    return NextResponse.json({ ok: true, record: out.record, requiresApproval: out.requiresApproval, approvalId: out.approval?.id ?? null });
  }
  if (body.action === "execute") {
    if (!body.approvalId) return NextResponse.json({ error: { code: "validation_error", message: "approvalId is required" } }, { status: 400 });
    const out = await executeApprovedDevAction(getStore(), actor, body.approvalId, appSecret());
    return NextResponse.json(out);
  }
  return NextResponse.json({ error: { code: "validation_error", message: "Unknown action" } }, { status: 400 });
});
