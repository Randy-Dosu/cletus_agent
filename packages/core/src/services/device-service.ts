import { createHash, randomBytes } from "node:crypto";
import { CletusError, ErrorCodes } from "../errors";
import { actionHash, isExpired, newId, nowIso, randomToken, safeEqual } from "../ids";
import type { GatewayActor } from "../llm/gateway";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission, type Device, type DeviceCommand, type DeviceCommandType } from "../types";
import { recordAudit } from "./audit-service";

export const DEVICE_CREDENTIAL_TTL_MINUTES = 60;
export const COMMAND_TTL_MINUTES = 5;

export function hashDeviceToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newDeviceToken(): { token: string; hash: string } {
  const token = `cdv_${randomToken(32)}`;
  return { token, hash: hashDeviceToken(token) };
}

function defaultRoots(platform: string): string[] {
  return platform.toLowerCase().includes("win")
    ? ["C:\\Users\\Public\\CletusWorkspace"]
    : [`${process.env.HOME || "/tmp"}/CletusWorkspace`];
}

export async function registerDevice(
  store: Store,
  actor: GatewayActor,
  input: { name: string; platform?: string; agentVersion?: string; approvedRoots?: string[]; allowlistedApps?: string[] },
): Promise<{ device: Device; credential: string }> {
  if (!can(actor, Permission.DEVICES_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Owner only", 403);
  if (!input.name?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Device name is required");
  const platform = (input.platform || "windows").slice(0, 60);
  const { token, hash } = newDeviceToken();
  const ts = nowIso();
  const device: Device = {
    id: newId("dev"),
    workspaceId: actor.workspaceId,
    ownerId: actor.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    name: input.name.trim().slice(0, 100),
    platform,
    agentVersion: (input.agentVersion || "0.1.0").slice(0, 32),
    status: "active",
    credentialHash: hash,
    credentialExpiresAt: new Date(Date.now() + DEVICE_CREDENTIAL_TTL_MINUTES * 60_000).toISOString(),
    lastSeenAt: null,
    pausedAt: null,
    revokedAt: null,
    approvedRoots: (input.approvedRoots?.length ? input.approvedRoots : defaultRoots(platform)).slice(0, 10),
    allowlistedApps: (input.allowlistedApps || ["notepad.exe", "calc.exe", "explorer.exe"]).slice(0, 30),
    os: platform,
  };
  await store.insert("devices", device);
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "device.registered",
    targetType: "device",
    targetId: device.id,
    outcome: "success",
    detail: { platform, roots: device.approvedRoots.length },
  });
  return { device, credential: token };
}

export async function authenticateDevice(store: Store, token: string): Promise<Device | null> {
  if (!token) return null;
  const hash = hashDeviceToken(token);
  const devices = await store.list<Device>("devices", { credentialHash: hash });
  const device = devices.find((d) => !d.deletedAt);
  if (!device) return null;
  if (device.status !== "active") return null;
  if (isExpired(device.credentialExpiresAt)) return null;
  return device;
}

/** Rotate the short-lived credential (called by the agent on its heartbeat). */
export async function rotateDeviceCredential(store: Store, device: Device): Promise<{ token: string; expiresAt: string }> {
  const { token, hash } = newDeviceToken();
  const expiresAt = new Date(Date.now() + DEVICE_CREDENTIAL_TTL_MINUTES * 60_000).toISOString();
  await store.update<Device>("devices", device.id, {
    credentialHash: hash,
    credentialExpiresAt: expiresAt,
    credentialRotatedAt: nowIso(),
    lastSeenAt: nowIso(),
  });
  return { token, expiresAt };
}

export async function heartbeatDevice(store: Store, device: Device, agentVersion?: string): Promise<Device> {
  const patch: Partial<Device> = { lastSeenAt: nowIso() };
  if (agentVersion) patch.agentVersion = agentVersion.slice(0, 32);
  return store.update<Device>("devices", device.id, patch);
}

export async function setDeviceStatus(store: Store, actor: GatewayActor, deviceId: string, status: "active" | "paused" | "revoked"): Promise<Device> {
  if (!can(actor, Permission.DEVICES_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Owner only", 403);
  const device = await store.get<Device>("devices", deviceId);
  if (!device || device.deletedAt || device.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Device not found", 404);
  const ts = nowIso();
  const patch: Partial<Device> = { status };
  if (status === "paused") patch.pausedAt = ts;
  if (status === "revoked") {
    patch.revokedAt = ts;
    patch.credentialHash = `revoked_${randomToken(8)}`;
    patch.credentialExpiresAt = ts;
  }
  if (status === "active") {
    patch.pausedAt = null;
    patch.revokedAt = null;
  }
  const updated = await store.update<Device>("devices", deviceId, patch);
  if (status !== "active") {
    // Cancel any pending commands immediately.
    const cmds = await store.list<DeviceCommand>("device_commands", { deviceId, status: "pending" });
    for (const c of cmds) await store.update<DeviceCommand>("device_commands", c.id, { status: "cancelled", finishedAt: ts, error: `Device ${status}` });
  }
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: `device.${status}`,
    targetType: "device",
    targetId: deviceId,
    outcome: "success",
  });
  return updated;
}

/** Normalise a path and verify it is within one of the approved roots (no traversal outside). */
export function resolveWithinRoots(pathValue: string, roots: string[]): { ok: true; path: string } | { ok: false; reason: string } {
  if (!pathValue || typeof pathValue !== "string") return { ok: false, reason: "Path is required" };
  const isWin = /^[A-Za-z]:[\\/]/.test(pathValue) || roots.some((r) => /^[A-Za-z]:\\/.test(r));
  const normalize = (p: string) => {
    const parts = p.replace(/\\/g, "/").split("/");
    const out: string[] = [];
    for (const part of parts) {
      if (!part || part === ".") continue;
      if (part === "..") {
        out.pop();
        continue;
      }
      out.push(part);
    }
    return (isWin ? "" : "/") + out.join("/");
  };
  const norm = normalize(pathValue).toLowerCase();
  const rootList = roots.map((r) => normalize(r).replace(/\/$/, "").toLowerCase());
  for (const root of rootList) {
    if (norm === root || norm.startsWith(root + "/")) {
      // Reject symlink-ish markers (the agent re-checks real paths at execution time)
      if (pathValue.includes("..")) return { ok: false, reason: "Path traversal is not allowed" };
      return { ok: true, path: normalize(pathValue) };
    }
  }
  return { ok: false, reason: "Path is outside the approved workspace roots" };
}

export interface QueueCommandInput {
  deviceId: string;
  type: DeviceCommandType;
  args: Record<string, unknown>;
  requestedBy: GatewayActor;
  approvalId?: string | null;
  secret: string;
}

/** Queue a scoped command for a device. The command is HMAC-signed and expires in 5 minutes. */
export async function queueDeviceCommand(store: Store, input: QueueCommandInput): Promise<DeviceCommand> {
  if (!can(input.requestedBy, Permission.DEVICES_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Owner only", 403);
  const device = await store.get<Device>("devices", input.deviceId);
  if (!device || device.deletedAt || device.workspaceId !== input.requestedBy.workspaceId) throw new CletusError(ErrorCodes.NOT_FOUND, "Device not found", 404);
  if (device.status !== "active") throw new CletusError(ErrorCodes.FORBIDDEN, `Device is ${device.status}`, 403);

  const allowed: DeviceCommandType[] = ["file.list", "file.read", "file.create", "file.write", "app.launch", "dev.status"];
  if (!allowed.includes(input.type)) throw new CletusError(ErrorCodes.TOOL_DENIED, `Unsupported device command: ${input.type}`, 403);

  if (input.type === "file.list" || input.type === "file.read" || input.type === "file.create" || input.type === "file.write") {
    const p = String(input.args.path || "");
    const res = resolveWithinRoots(p, device.approvedRoots);
    if (!res.ok) throw new CletusError(ErrorCodes.TOOL_DENIED, res.reason, 403);
    input.args = { ...input.args, path: res.path };
  }
  if (input.type === "app.launch") {
    const app = String(input.args.app || "");
    if (!device.allowlistedApps.some((a) => a.toLowerCase() === app.toLowerCase())) {
      throw new CletusError(ErrorCodes.TOOL_DENIED, `Application "${app}" is not on this device's allowlist`, 403);
    }
  }
  if (input.type === "file.write" || input.type === "file.create") {
    const content = String(input.args.content ?? "");
    if (content.length > 200_000) throw new CletusError(ErrorCodes.VALIDATION, "File content is too large for a device command");
  }
  const ts = nowIso();
  const commandId = newId("cmd");
  const expiresAt = new Date(Date.now() + COMMAND_TTL_MINUTES * 60_000).toISOString();
  const signature = actionHash({ commandId, deviceId: device.id, type: input.type, args: input.args, expiresAt }, input.secret);
  const command: DeviceCommand = {
    id: newId("dcm"),
    workspaceId: device.workspaceId,
    ownerId: input.requestedBy.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    deviceId: device.id,
    type: input.type,
    args: input.args,
    status: "pending",
    commandId,
    expiresAt,
    signature,
    approvalId: input.approvalId ?? null,
    result: null,
    error: null,
    requestedBy: input.requestedBy.id,
  };
  await store.insert("device_commands", command);
  await recordAudit(store, {
    workspaceId: device.workspaceId,
    actorId: input.requestedBy.id,
    action: "device.command_queued",
    targetType: "device_command",
    targetId: command.id,
    outcome: "pending",
    detail: { type: input.type, deviceId: device.id },
  });
  return command;
}

export function verifyCommandSignature(command: DeviceCommand, secret: string): boolean {
  const expected = actionHash(
    { commandId: command.commandId, deviceId: command.deviceId, type: command.type, args: command.args, expiresAt: command.expiresAt },
    secret,
  );
  return safeEqual(expected, command.signature);
}

/** Poll pending commands for a device: expired ones are marked expired and never delivered. */
export async function pollDeviceCommands(store: Store, device: Device): Promise<DeviceCommand[]> {
  if (device.status !== "active") return [];
  const pending = (await store.list<DeviceCommand>("device_commands", { deviceId: device.id, status: "pending" })).filter((c) => !c.deletedAt);
  const deliverable: DeviceCommand[] = [];
  for (const c of pending) {
    if (isExpired(c.expiresAt)) {
      await store.update<DeviceCommand>("device_commands", c.id, { status: "expired", finishedAt: nowIso(), error: "Command expired before delivery" });
      continue;
    }
    await store.update<DeviceCommand>("device_commands", c.id, { status: "delivered", deliveredAt: nowIso() });
    deliverable.push({ ...c, status: "delivered" });
  }
  return deliverable;
}

export async function completeDeviceCommand(
  store: Store,
  device: Device,
  commandId: string,
  result: { ok: boolean; summary: string; data?: Record<string, unknown>; error?: string },
): Promise<DeviceCommand> {
  const cmds = await store.list<DeviceCommand>("device_commands", { deviceId: device.id });
  const cmd = cmds.find((c) => c.commandId === commandId || c.id === commandId);
  if (!cmd) throw new CletusError(ErrorCodes.NOT_FOUND, "Command not found", 404);
  if (cmd.status !== "delivered" && cmd.status !== "pending") throw new CletusError(ErrorCodes.CONFLICT, `Command is already ${cmd.status}`, 409);
  const updated = await store.update<DeviceCommand>("device_commands", cmd.id, {
    status: result.ok ? "completed" : "failed",
    result: { ok: result.ok, summary: result.summary, data: result.data },
    error: result.ok ? null : result.error || result.summary,
    finishedAt: nowIso(),
  });
  await recordAudit(store, {
    workspaceId: device.workspaceId,
    actorId: device.ownerId,
    actorType: "agent",
    action: result.ok ? "device.command_completed" : "device.command_failed",
    targetType: "device_command",
    targetId: cmd.id,
    outcome: result.ok ? "success" : "failure",
    detail: { type: cmd.type },
  });
  return updated;
}

export async function listDevices(store: Store, workspaceId: string): Promise<Device[]> {
  const devices = await store.list<Device>("devices", { workspaceId });
  return devices.filter((d) => !d.deletedAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function generateCommandSecretFromEnv(env: Record<string, string | undefined> = process.env): string {
  const s = env.CLETUS_APP_SECRET;
  if (s && s.length >= 16) return s;
  if ((env.CLETUS_MODE || "demo") === "demo") return "cletus-demo-mode-local-secret-not-for-production";
  throw new CletusError(ErrorCodes.POLICY_UNAVAILABLE, "CLETUS_APP_SECRET is required for device command signing", 503);
}

export function commandNonce(): string {
  return randomBytes(8).toString("hex");
}
