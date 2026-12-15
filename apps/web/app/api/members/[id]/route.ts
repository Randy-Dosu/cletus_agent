import { NextResponse } from "next/server";
import { setMemberStatus, updateMemberPermissions } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth } from "@/lib/session";

export const dynamic = "force-dynamic";

export const PATCH = withApi(async (req, _ctx, params) => {
  const { actor } = await requireAuth();
  const id = params.id;
  const body = await readJson<{ permissions?: string[]; status?: "active" | "suspended" | "revoked" }>(req);
  const store = getStore();
  if (body.status) {
    const updated = await setMemberStatus(store, actor, id, body.status);
    return NextResponse.json({ ok: true, member: { id: updated.id, status: updated.status } });
  }
  if (body.permissions) {
    const updated = await updateMemberPermissions(store, actor, id, body.permissions);
    return NextResponse.json({ ok: true, member: { id: updated.id, permissions: updated.permissions } });
  }
  return NextResponse.json({ error: { code: "validation_error", message: "Nothing to update" } }, { status: 400 });
});
