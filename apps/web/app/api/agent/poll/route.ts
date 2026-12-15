import { NextResponse } from "next/server";
import { authenticateDevice, pollDeviceCommands, verifyCommandSignature, generateCommandSecretFromEnv, type DeviceCommand } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Agent polls for pending signed commands (outbound pull only). */
export const GET = withApi(async (req) => {
  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const store = getStore();
  const device = await authenticateDevice(store, token);
  if (!device) return NextResponse.json({ error: { code: "unauthenticated", message: "Device credential is invalid, expired or revoked" } }, { status: 401 });
  const secret = generateCommandSecretFromEnv(process.env);
  // Expired commands are dropped; only validly signed commands are returned.
  await pollDeviceCommands(store, device);
  const delivered = await store.list<DeviceCommand>("device_commands", { deviceId: device.id, status: "delivered" });
  const commands = delivered
    .filter((c) => !c.deletedAt && verifyCommandSignature(c, secret))
    .map((c) => ({ id: c.id, commandId: c.commandId, type: c.type, args: c.args, expiresAt: c.expiresAt, signature: c.signature }));
  return NextResponse.json({ ok: true, commands });
});
