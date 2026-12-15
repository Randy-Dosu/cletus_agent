import { NextResponse } from "next/server";
import { Permission, registerDevice } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Register a Windows (or other) device. Returns a one-time short-lived device credential. */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.DEVICES_MANAGE);
  const body = await readJson<{ name?: string; platform?: string; agentVersion?: string; approvedRoots?: string[]; allowlistedApps?: string[] }>(req);
  if (!body.name) return NextResponse.json({ error: { code: "validation_error", message: "name is required" } }, { status: 400 });
  const { device, credential } = await registerDevice(getStore(), actor, { ...body, name: body.name });
  return NextResponse.json({
    ok: true,
    device: { id: device.id, name: device.name, platform: device.platform, status: device.status, approvedRoots: device.approvedRoots, allowlistedApps: device.allowlistedApps },
    credential,
    note: "Store this credential on the device only. It expires in 60 minutes and is rotated on each heartbeat.",
  });
});
