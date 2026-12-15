import { NextResponse } from "next/server";
import { exportMemory, listMemory, Permission, proposeMemory } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.MEMORY_READ);
  const url = new URL(req.url);
  if (url.searchParams.get("export") === "1") {
    return NextResponse.json(await exportMemory(getStore(), actor));
  }
  const items = await listMemory(getStore(), actor, { includeArchived: url.searchParams.get("archived") === "1" });
  return NextResponse.json({ items });
});

export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.MEMORY_WRITE);
  const body = await readJson<{ content?: string; category?: string; expiresAt?: string | null }>(req);
  if (!body.content) return NextResponse.json({ error: { code: "validation_error", message: "content is required" } }, { status: 400 });
  const item = await proposeMemory(getStore(), actor, { content: body.content, category: body.category, expiresAt: body.expiresAt ?? null, source: "user" });
  return NextResponse.json({ ok: true, item });
});
