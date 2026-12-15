import { NextResponse } from "next/server";
import { Permission, updateAgent } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const PATCH = withApi(async (req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.INTEGRATIONS_MANAGE);
  const body = await readJson<{ status?: "active" | "disabled"; scopes?: string[]; name?: string }>(req);
  const agent = await updateAgent(getStore(), actor, params.id, body);
  return NextResponse.json({ ok: true, agent });
});
