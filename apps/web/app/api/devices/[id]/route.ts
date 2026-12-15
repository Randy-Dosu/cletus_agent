import { NextResponse } from "next/server";
import { queueDeviceCommand, setDeviceStatus, type DeviceCommandType, type Device, generateCommandSecretFromEnv } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth, requirePermission } from "@/lib/session";
import { appSecret } from "@/lib/env";

export const dynamic = "force-dynamic";

export const GET = withApi(async (_req, _ctx, params) => {
  const { actor } = await requireAuth();
  const store = getStore();
  const device = await store.get<Device>("devices", params.id);
  if (!device || device.deletedAt || device.workspaceId !== actor.workspaceId) {
    return NextResponse.json({ error: { code: "not_found", message: "Device not found" } }, { status: 404 });
  }
  const commands = (await store.list("device_commands", { deviceId: device.id })).filter((c) => !c.deletedAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 30);
  return NextResponse.json({ device: { ...device, credentialHash: undefined }, commands });
});

export const PATCH = withApi(async (req, _ctx, params) => {
  const { actor } = await requirePermission("devices.manage");
  const body = await readJson<{ status?: "active" | "paused" | "revoked" }>(req);
  if (!body.status) return NextResponse.json({ error: { code: "validation_error", message: "status is required" } }, { status: 400 });
  const updated = await setDeviceStatus(getStore(), actor, params.id, body.status);
  return NextResponse.json({ ok: true, device: { id: updated.id, status: updated.status } });
});

/** Queue a scoped command: file.list | file.read | file.create | file.write | app.launch | dev.status */
export const POST = withApi(async (req, _ctx, params) => {
  const { actor } = await requirePermission("devices.manage");
  const body = await readJson<{ type?: DeviceCommandType; args?: Record<string, unknown>; approvalId?: string }>(req);
  if (!body.type) return NextResponse.json({ error: { code: "validation_error", message: "type is required" } }, { status: 400 });
  const cmd = await queueDeviceCommand(getStore(), {
    deviceId: params.id,
    type: body.type,
    args: body.args || {},
    requestedBy: actor,
    approvalId: body.approvalId ?? null,
    secret: generateCommandSecretFromEnv(process.env) || appSecret(),
  });
  return NextResponse.json({ ok: true, command: { id: cmd.id, commandId: cmd.commandId, type: cmd.type, status: cmd.status, expiresAt: cmd.expiresAt } });
});
