import { NextResponse } from "next/server";
import { beginMfaSetup, confirmMfaSetup, disableMfa, otpauthUri } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth } from "@/lib/session";

export const GET = withApi(async () => {
  const { user } = await requireAuth();
  const store = getStore();
  const { secret } = await beginMfaSetup(store, user.id);
  return NextResponse.json({ secret, otpauthUri: otpauthUri(user.email, secret) });
});

export const POST = withApi(async (req) => {
  const { user, actor } = await requireAuth();
  const store = getStore();
  const body = await readJson<{ code?: string }>(req);
  if (!body.code) return NextResponse.json({ error: { code: "validation_error", message: "Code is required" } }, { status: 400 });
  const result = await confirmMfaSetup(store, user.id, body.code);
  return NextResponse.json({ ok: true, recoveryCodes: result.recoveryCodes, workspaceId: actor.workspaceId });
});

export const DELETE = withApi(async (req) => {
  const { user } = await requireAuth();
  const store = getStore();
  const body = await readJson<{ code?: string }>(req);
  if (!body.code) return NextResponse.json({ error: { code: "validation_error", message: "Code is required" } }, { status: 400 });
  await disableMfa(store, user.id, body.code);
  return NextResponse.json({ ok: true });
});
