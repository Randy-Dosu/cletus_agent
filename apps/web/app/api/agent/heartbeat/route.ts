import { NextResponse } from "next/server";
import { authenticateDevice, heartbeatDevice, rotateDeviceCredential } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Agent → backend outbound heartbeat. No inbound remote-control port is opened on the device.
 * Credentials are short-lived and rotated on every heartbeat.
 */
export const POST = withApi(async (req) => {
  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const store = getStore();
  const device = await authenticateDevice(store, token);
  if (!device) return NextResponse.json({ error: { code: "unauthenticated", message: "Device credential is invalid, expired or revoked" } }, { status: 401 });
  const body = await readJson<{ agentVersion?: string }>(req).catch(() => ({} as { agentVersion?: string }));
  await heartbeatDevice(store, device, body.agentVersion);
  const rotated = await rotateDeviceCredential(store, device);
  return NextResponse.json({
    ok: true,
    deviceId: device.id,
    status: device.status,
    approvedRoots: device.approvedRoots,
    allowlistedApps: device.allowlistedApps,
    credential: rotated.token,
    credentialExpiresAt: rotated.expiresAt,
    pollIntervalSeconds: 5,
  });
});
