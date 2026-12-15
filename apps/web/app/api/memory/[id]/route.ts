import { NextResponse } from "next/server";
import { deleteMemory, Permission, updateMemory } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const PATCH = withApi(async (req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.MEMORY_WRITE);
  const body = await readJson<{ content?: string; category?: string; status?: "proposed" | "active" | "archived"; expiresAt?: string | null; confidence?: number }>(req);
  const item = await updateMemory(getStore(), actor, params.id, body);
  return NextResponse.json({ ok: true, item });
});

export const DELETE = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.MEMORY_WRITE);
  await deleteMemory(getStore(), actor, params.id);
  return NextResponse.json({ ok: true });
});
