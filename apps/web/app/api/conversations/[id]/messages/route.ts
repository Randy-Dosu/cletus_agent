import { NextResponse } from "next/server";
import { resumeAfterApproval, sendMessage, listMessages, getConversationForActor, isCletusError, ErrorCodes } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission("chat.use");
  const store = getStore();
  const conv = await getConversationForActor(store, actor, params.id);
  return NextResponse.json({ messages: await listMessages(store, conv.id) });
});

export const POST = withApi(async (req, _ctx, params) => {
  const { actor } = await requirePermission("chat.use");
  const store = getStore();
  const body = await readJson<{ content?: string; approvalId?: string }>(req);

  if (body.approvalId) {
    const out = await resumeAfterApproval(store, actor, body.approvalId);
    return NextResponse.json({
      ok: true,
      conversation: out.conversation,
      messages: await listMessages(store, out.conversation.id),
      assistantMessage: out.assistantMessage,
      provider: out.provider,
      model: out.model,
    });
  }

  if (!body.content) {
    return NextResponse.json({ error: { code: "validation_error", message: "content is required" } }, { status: 400 });
  }

  try {
    const out = await sendMessage(store, actor, params.id, { content: body.content });
    const messages = await listMessages(store, out.conversation.id);
    if (out.pendingApprovalId) {
      return NextResponse.json({
        ok: true,
        status: "approval_required",
        pendingApprovalId: out.pendingApprovalId,
        approval: out.approval ? {
          id: out.approval.id,
          purpose: out.approval.purpose,
          provider: out.approval.provider,
          model: out.approval.model,
          expiresAt: out.approval.expiresAt,
          dataSummary: out.approval.dataSummary,
        } : undefined,
        messages,
        conversation: out.conversation,
      });
    }
    return NextResponse.json({
      ok: true,
      status: "answered",
      messages,
      conversation: out.conversation,
      assistantMessage: out.assistantMessage,
      provider: out.provider,
      model: out.model,
    });
  } catch (err) {
    if (isCletusError(err) && err.code === ErrorCodes.RESTRICTED_SECRET_BLOCKED) {
      const messages = await listMessages(store, params.id);
      return NextResponse.json(
        { error: { code: err.code, message: err.message }, status: "blocked", messages },
        { status: err.status },
      );
    }
    throw err;
  }
});
