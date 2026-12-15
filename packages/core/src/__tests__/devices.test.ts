import { describe, expect, it } from "vitest";
import {
  authenticateDevice,
  completeDeviceCommand,
  ErrorCodes,
  MemoryStore,
  pollDeviceCommands,
  queueDeviceCommand,
  registerDevice,
  registerOwner,
  resolveWithinRoots,
  rotateDeviceCredential,
  setDeviceStatus,
  toActorForTest,
  verifyCommandSignature,
  type DeviceCommand,
} from "../test-helpers";

const SECRET = "test-secret-for-approvals-0123456789";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "o@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor = await toActorForTest(store, owner.user.id);
  const { device, credential } = await registerDevice(store, actor, { name: "Test PC", platform: "windows", approvedRoots: ["C:\\Users\\Public\\CletusWorkspace"] });
  return { store, actor, device, credential };
}

describe("Phase 5 local agent protocol", () => {
  it("registers a device with a hashed short-lived credential and authenticates with it", async () => {
    const { store, device, credential } = await setup();
    expect(device.credentialHash).not.toBe(credential);
    const authed = await authenticateDevice(store, credential);
    expect(authed?.id).toBe(device.id);
    expect(await authenticateDevice(store, "cdv_wrong")).toBeNull();
  });

  it("path canonicalisation blocks traversal and paths outside approved roots", () => {
    const roots = ["C:\\Users\\Public\\CletusWorkspace"];
    expect(resolveWithinRoots("C:\\Users\\Public\\CletusWorkspace\\notes.txt", roots).ok).toBe(true);
    expect(resolveWithinRoots("C:\\Users\\Public\\CletusWorkspace\\..\\..\\Windows\\System32", roots).ok).toBe(false);
    expect(resolveWithinRoots("C:\\Windows\\System32\\cmd.exe", roots).ok).toBe(false);
    expect(resolveWithinRoots("/etc/passwd", roots).ok).toBe(false);
  });

  it("queues signed commands, rejects out-of-root paths, and delivers them once", async () => {
    const { store, actor, device } = await setup();
    const cmd = await queueDeviceCommand(store, {
      deviceId: device.id,
      type: "file.create",
      args: { path: "C:\\Users\\Public\\CletusWorkspace\\hello.txt", content: "hi" },
      requestedBy: actor,
      secret: SECRET,
    });
    expect(verifyCommandSignature(cmd, SECRET)).toBe(true);
    expect(verifyCommandSignature({ ...cmd, args: { path: "C:\\Windows\\evil.txt", content: "x" } }, SECRET)).toBe(false);

    await expect(
      queueDeviceCommand(store, { deviceId: device.id, type: "file.read", args: { path: "C:\\Windows\\System32\\config" }, requestedBy: actor, secret: SECRET }),
    ).rejects.toMatchObject({ code: ErrorCodes.TOOL_DENIED });

    await expect(
      queueDeviceCommand(store, { deviceId: device.id, type: "app.launch", args: { app: "powershell.exe" }, requestedBy: actor, secret: SECRET }),
    ).rejects.toMatchObject({ code: ErrorCodes.TOOL_DENIED });

    const delivered = await pollDeviceCommands(store, device);
    expect(delivered.length).toBe(1);
    expect(delivered[0].commandId).toBe(cmd.commandId);
    // Second poll: delivered commands are not returned again
    expect((await pollDeviceCommands(store, device)).length).toBe(0);

    const done = await completeDeviceCommand(store, device, cmd.commandId, { ok: true, summary: "Wrote 2 chars" });
    expect(done.status).toBe("completed");
  });

  it("expired commands are never delivered", async () => {
    const { store, actor, device } = await setup();
    const cmd = await queueDeviceCommand(store, {
      deviceId: device.id,
      type: "file.list",
      args: { path: "C:\\Users\\Public\\CletusWorkspace" },
      requestedBy: actor,
      secret: SECRET,
    });
    await store.update<DeviceCommand>("device_commands", cmd.id, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    const delivered = await pollDeviceCommands(store, device);
    expect(delivered.length).toBe(0);
    const after = await store.get<DeviceCommand>("device_commands", cmd.id);
    expect(after?.status).toBe("expired");
  });

  it("revoked device credential stops working immediately and pending commands are cancelled", async () => {
    const { store, actor, device, credential } = await setup();
    await queueDeviceCommand(store, { deviceId: device.id, type: "dev.status", args: {}, requestedBy: actor, secret: SECRET });
    await setDeviceStatus(store, actor, device.id, "revoked");
    expect(await authenticateDevice(store, credential)).toBeNull();
    const cmds = await store.list<DeviceCommand>("device_commands", { deviceId: device.id });
    expect(cmds.every((c) => c.status === "cancelled")).toBe(true);
    // Rotating the old credential object also cannot authenticate
    const refreshed = await store.get<typeof device>("devices", device.id);
    expect(await authenticateDevice(store, (await rotateDeviceCredential(store, refreshed!)).token)).toBeNull();
  });

  it("paused device cannot receive or execute commands until re-activated", async () => {
    const { store, actor, device, credential } = await setup();
    await setDeviceStatus(store, actor, device.id, "paused");
    expect(await authenticateDevice(store, credential)).toBeNull();
    await expect(queueDeviceCommand(store, { deviceId: device.id, type: "dev.status", args: {}, requestedBy: actor, secret: SECRET })).rejects.toMatchObject({
      code: ErrorCodes.FORBIDDEN,
    });
    await setDeviceStatus(store, actor, device.id, "active");
    expect((await authenticateDevice(store, credential))?.status).toBe("active");
  });

  it("trusted users cannot manage devices (owner-only)", async () => {
    const { store, device } = await setup();
    const { inviteTrustedUser, acceptInvitation } = await import("../test-helpers");
    const owners = await store.list<import("../types").WorkspaceMember>("workspace_members", { workspaceId: device.workspaceId });
    const ownerMember = owners.find((m) => m.role === "owner")!;
    const ownerActor = await toActorForTest(store, ownerMember.userId);
    const { token } = await inviteTrustedUser(store, ownerActor, { email: "tu@g.co", permissions: ["devices.manage", "chat.use"] });
    const accepted = await acceptInvitation(store, { token, displayName: "TU", password: "AnotherLongPass123" });
    const trusted = await toActorForTest(store, accepted.user.id);
    await expect(registerDevice(store, trusted, { name: "Rogue" })).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
    await expect(setDeviceStatus(store, trusted, device.id, "revoked")).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
  });
});
