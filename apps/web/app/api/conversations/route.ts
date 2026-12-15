import { NextResponse } from "next/server";
import { createConversation } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requirePermission("chat.use");
  const store = getStore();
  const conversations = (await store.list("conversations", { ownerId: actor.id }))
    .filter((c) => !c.deletedAt)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return NextResponse.json({ conversations });
});

export const POST = withApi(async (req) => {
  const { actor, user } = await requirePermission("chat.use");
  const body = await readJson<{ title?: string }>(req).catch(() => ({} as { title?: string }));
  const conv = await createConversation(getStore(), actor, { title: body?.title, language: user.language });
  return NextResponse.json({ ok: true, conversation: conv });
});
