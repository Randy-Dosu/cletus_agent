import { NextResponse } from "next/server";
import { Permission, simulatePolicy } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Policy dry-run: shows exactly what the privacy gateway would do with this text, without calling any provider. */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.CHAT);
  const body = await readJson<{ text?: string; provider?: string | null; purpose?: string }>(req);
  if (!body.text || !body.text.trim()) return NextResponse.json({ error: { code: "validation_error", message: "text is required" } }, { status: 400 });
  const result = await simulatePolicy(getStore(), actor.workspaceId, { text: body.text, provider: body.provider ?? null, purpose: body.purpose });
  return NextResponse.json({ ok: true, simulation: result });
});
