import { NextResponse } from "next/server";
import { deleteConversation, exportConversation, getConversationForActor, listMessages } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async (req, _ctx, params) => {
  const { actor } = await requirePermission("chat.use");
  const store = getStore();
  const conv = await getConversationForActor(store, actor, params.id);
  const messages = await listMessages(store, conv.id);
  return NextResponse.json({ conversation: conv, messages });
});

export const DELETE = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission("chat.use");
  await deleteConversation(getStore(), actor, params.id);
  return NextResponse.json({ ok: true });
});

export const POST = withApi(async (_req, _ctx, params) => {
  // Export conversation (JSON)
  const { actor } = await requirePermission("chat.use");
  const exported = await exportConversation(getStore(), actor, params.id);
  return NextResponse.json(exported);
});
