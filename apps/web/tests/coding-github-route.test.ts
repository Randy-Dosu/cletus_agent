import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ auth: vi.fn(), token: vi.fn(), list: vi.fn(), snapshot: vi.fn(), put: vi.fn(), remove: vi.fn(), register: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/session", () => ({ requirePermission: mock.auth }));
vi.mock("@/lib/store", () => ({ getStore: () => ({}) }));
vi.mock("@/lib/env", () => ({ appSecret: () => "secret" }));
vi.mock("@/lib/file-storage", () => ({ putObject: mock.put, deleteObject: mock.remove, objectKey: () => "private/object.zip" }));
vi.mock("@/lib/github-project", async (original) => ({ ...(await original<typeof import("../lib/github-project")>()), fetchGithubSnapshot: mock.snapshot }));
vi.mock("@cletus/core", async (original) => ({ ...(await original<typeof import("@cletus/core")>()), getConnectorAccessToken: mock.token, listGithubRepos: mock.list, registerIncomingFile: mock.register, recordAudit: mock.audit }));
import { GET, POST } from "../app/api/coding-github/route";
const ctx = { params: Promise.resolve({}) };
const actor = { id: "user_1", workspaceId: "ws_1", role: "owner" };
const request = (body: unknown, origin = "https://app.test") => new Request("https://app.test/api/coding-github", { method: "POST", headers: { host: "app.test", origin, "content-type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); mock.auth.mockResolvedValue({ actor }); mock.token.mockResolvedValue({ token: "secret" }); mock.snapshot.mockResolvedValue({ sha: "a".repeat(40), zip: Buffer.from([80,75,3,4,1,2]) }); mock.register.mockImplementation(async (_store, _actor, input) => ({ id: input.id, filename: input.filename })); });
describe("GitHub project routes", () => {
  it("enforces owner and same-origin checks before retrieving credentials", async () => {
    mock.auth.mockResolvedValue({ actor: { ...actor, role: "trusted_user" } });
    expect((await GET(new Request("https://app.test"), ctx)).status).toBe(403);
    expect((await POST(request({ repo: "a/b" }), ctx)).status).toBe(403);
    mock.auth.mockResolvedValue({ actor });
    expect((await POST(request({ repo: "a/b" }, "https://evil.test"), ctx)).status).toBe(403);
    expect((await POST(request({ repo: "../bad" }), ctx)).status).toBe(400);
    expect(mock.token).not.toHaveBeenCalled(); expect(mock.snapshot).not.toHaveBeenCalled();
  });
  it("imports only through the current workspace connection and keeps credentials out of the response", async () => {
    const response = await POST(request({ repo: "owner/repo" }), ctx);
    const body = await response.json();
    expect(response.status).toBe(200); expect(body.commit).toBe("a".repeat(40));
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(mock.token).toHaveBeenCalledWith({}, "ws_1", "github", "secret");
    expect(mock.snapshot).toHaveBeenCalledWith("owner/repo", "secret");
    expect(mock.register).toHaveBeenCalledWith({}, actor, expect.objectContaining({ kind: "archive", storagePath: "private/object.zip" }));
    expect(mock.audit).toHaveBeenCalledWith({}, expect.objectContaining({ action: "coding.github_imported" }));
  });
  it("deletes temporary storage when registration fails", async () => {
    mock.register.mockRejectedValue(new Error("quota"));
    expect((await POST(request({ repo: "owner/repo" }), ctx)).status).toBe(500);
    expect(mock.remove).toHaveBeenCalledWith("private/object.zip");
  });
});
