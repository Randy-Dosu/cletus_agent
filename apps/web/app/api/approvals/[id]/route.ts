import { NextResponse } from "next/server";
import { approveApproval, rejectApproval, Permission, type Approval } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { appSecret } from "@/lib/env";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.CHAT);
  const approval = await getStore().get<Approval>("approvals", params.id);
  if (!approval || approval.deletedAt || approval.workspaceId !== actor.workspaceId) {
    return NextResponse.json({ error: { code: "not_found", message: "Approval not found" } }, { status: 404 });
  }
  return NextResponse.json({ approval });
});

export const POST = withApi(async (req, _ctx, params) => {
  const body = await readJson<{ action?: "approve" | "reject"; note?: string; expectedHash?: string }>(req);
  const store = getStore();
  if (body.action === "approve") {
    const { actor } = await requirePermission(Permission.LLM_APPROVE);
    const updated = await approveApproval(store, appSecret(), params.id, actor.id, { expectedHash: body.expectedHash });
    return NextResponse.json({ ok: true, status: updated.status, actionHash: updated.actionHash });
  }
  if (body.action === "reject") {
    const { actor } = await requirePermission(Permission.LLM_APPROVE);
    const updated = await rejectApproval(store, params.id, actor.id, body.note);
    return NextResponse.json({ ok: true, status: updated.status });
  }
  return NextResponse.json({ error: { code: "validation_error", message: "action must be approve or reject" } }, { status: 400 });
});
