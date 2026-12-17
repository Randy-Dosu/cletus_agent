import { beforeEach, describe, expect, it, vi } from "vitest";
const { auth, getFile, getObject, run, audit } = vi.hoisted(() => ({ auth: vi.fn(), getFile: vi.fn(), getObject: vi.fn(), run: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/session", () => ({ requirePermission: auth }));
vi.mock("@/lib/store", () => ({ getStore: () => ({}) }));
vi.mock("@/lib/file-storage", () => ({ getObject }));
vi.mock("@/lib/coding-sandbox", () => ({ runUploadedProjectTests: run }));
vi.mock("@cletus/core", async (original) => ({ ...(await original<typeof import("@cletus/core")>()), getFileForActor: getFile, recordAudit: audit }));
import { POST } from "../app/api/coding-project/route";
const ctx = { params: Promise.resolve({}) };
const make = (body: unknown, origin = "https://app.test") => new Request("https://app.test/api/coding-project", { method: "POST", headers: { host: "app.test", origin, "content-type": "application/json" }, body: JSON.stringify(body) });
const actor = { id: "user_1", workspaceId: "ws_1", role: "owner" };
const file = { id: "fil_123", ownerId: "user_1", workspaceId: "ws_1", kind: "archive", mime: "application/zip", size: 4, scanStatus: "quarantined", storagePath: "private" };
beforeEach(() => { vi.clearAllMocks(); auth.mockResolvedValue({ actor }); getFile.mockResolvedValue(file); getObject.mockResolvedValue(Buffer.from([80,75,3,4])); run.mockResolvedValue({ phase: "test", output: "ok", exitCode: 0, truncated: false }); });
describe("uploaded project endpoint", () => {
  it("requires owner and same-origin requests", async () => {
    auth.mockResolvedValue({ actor: { ...actor, role: "trusted_user" } });
    expect((await POST(make({ fileId: "fil_123", test: "node-test" }), ctx)).status).toBe(403);
    auth.mockResolvedValue({ actor });
    expect((await POST(make({ fileId: "fil_123", test: "node-test" }, "https://evil.test"), ctx)).status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });
  it("rejects other workspaces, rejected files, and unsafe reads", async () => {
    getFile.mockResolvedValue({ ...file, workspaceId: "ws_other" });
    expect((await POST(make({ fileId: "fil_123", test: "node-test" }), ctx)).status).toBe(404);
    getFile.mockResolvedValue({ ...file, scanStatus: "rejected" });
    expect((await POST(make({ fileId: "fil_123", test: "node-test" }), ctx)).status).toBe(400);
    expect((await POST(make({ fileId: "fil_123", test: "read", filePath: "../file" }), ctx)).status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });
  it("validates edit and command payloads", async () => {
    expect((await POST(make({ fileId: "fil_123", test: "edit", filePath: "../bad", content: "x" }), ctx)).status).toBe(400);
    expect((await POST(make({ fileId: "fil_123", test: "edit", filePath: "x", content: "x".repeat(12001) }), ctx)).status).toBe(400);
    expect((await POST(make({ fileId: "fil_123", test: "command", command: " " }), ctx)).status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });
  it("runs only an authorized selected project and records a metadata-only audit", async () => {
    const res = await POST(make({ fileId: "fil_123", test: "read", filePath: "src/app.js" }), ctx);
    expect(res.status).toBe(200);
    expect(run).toHaveBeenCalledWith(Buffer.from([80,75,3,4]), "read", "src/app.js", { content: undefined, command: undefined });
    expect(audit).toHaveBeenCalledWith({}, expect.objectContaining({ actorId: "user_1", targetId: "fil_123", detail: { test: "read" } }));
  });
});
