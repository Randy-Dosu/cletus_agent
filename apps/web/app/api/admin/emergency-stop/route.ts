import { NextResponse } from "next/server";
import { getWorkspace, Permission, setEmergencyStop } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requireAuth();
  const ws = await getWorkspace(getStore(), actor.workspaceId);
  return NextResponse.json({ emergencyStop: Boolean(ws.settings.emergencyStop) });
});

/** Toggle the owner kill switch. Halts external LLM disclosure and automations until turned off. */
export const POST = withApi(async (req) => {
  const { actor } = await requireAuth();
  if (actor.role !== "owner") return NextResponse.json({ error: { code: "forbidden", message: "Only the owner can toggle the emergency stop" } }, { status: 403 });
  const body = await readJson<{ active?: boolean }>(req);
  const ws = await setEmergencyStop(getStore(), actor, body.active !== false);
  return NextResponse.json({ ok: true, emergencyStop: Boolean(ws.settings.emergencyStop) });
});
