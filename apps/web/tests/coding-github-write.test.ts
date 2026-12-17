import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ auth: vi.fn(), token: vi.fn(), prepare: vi.fn(), write: vi.fn(), create: vi.fn(), approve: vi.fn(), consume: vi.fn(), get: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/session", () => ({ requirePermission: m.auth }));
vi.mock("@/lib/env", () => ({ appSecret: () => "app-secret" }));
vi.mock("@/lib/store", () => ({ getStore: () => ({ get: m.get }) }));
vi.mock("@/lib/github-project", async (original) => ({ ...(await original<typeof import("../lib/github-project")>()), prepareGithubFileChange: m.prepare, writeGithubFile: m.write }));
vi.mock("@cletus/core", async (original) => ({ ...(await original<typeof import("@cletus/core")>()), getConnectorAccessToken: m.token, createApproval: m.create, approveApproval: m.approve, consumeApproval: m.consume, recordAudit: m.audit }));
import { POST } from "../app/api/coding-github/write/route";
const actor = { id: "usr_1", workspaceId: "ws_1", role: "owner" };
const ctx = { params: Promise.resolve({}) };
const req = (payload: unknown, origin = "https://app.test") => new Request("https://app.test/api/coding-github/write", { method: "POST", headers: { host: "app.test", origin, "content-type": "application/json" }, body: JSON.stringify(payload) });
let saved: Record<string, unknown>;
beforeEach(() => {
  vi.clearAllMocks(); m.auth.mockResolvedValue({ actor }); m.token.mockResolvedValue({ token: "secret" });
  m.prepare.mockResolvedValue({ branch: "main", blob: "a".repeat(40) });
  m.create.mockImplementation(async (_store, _secret, input) => { saved = { ...input, id: "apr_1", actionHash: "hash", status: "pending" }; return saved; });
  m.get.mockImplementation(async () => saved);
  m.approve.mockImplementation(async () => { if (saved.status !== "pending") throw new Error("already consumed"); saved.status = "approved"; });
  m.consume.mockImplementation(async () => { saved.status = "consumed"; });
  m.write.mockResolvedValue({ commit: "b".repeat(40) });
});
const proposal = { action: "prepare", repo: "https://github.com/owner/repo", path: "src/app.js", commit: "c".repeat(40), content: "hello world" };
describe("GitHub file write approval", () => {
  it("requires owner, same-origin, safe paths and secret-free content", async () => {
    m.auth.mockResolvedValue({ actor: { ...actor, role: "trusted_user" } }); expect((await POST(req(proposal), ctx)).status).toBe(403);
    m.auth.mockResolvedValue({ actor }); expect((await POST(req(proposal, "https://evil.test"), ctx)).status).toBe(403);
    expect((await POST(req({ ...proposal, path: ".github/workflows/a.yml" }), ctx)).status).toBe(400);
    expect((await POST(req({ ...proposal, content: "-----BEGIN PRIVATE KEY-----" }), ctx)).status).toBe(400);
    expect(m.prepare).not.toHaveBeenCalled(); expect(m.write).not.toHaveBeenCalled();
  });
  it("binds the exact file, branch and content to a one-time approval", async () => {
    const response = await POST(req(proposal), ctx); expect(response.status).toBe(200);
    const out = await response.json(); expect(out).toMatchObject({ repo: "owner/repo", branch: "main", path: "src/app.js", approvalId: "apr_1" });
    expect(m.write).not.toHaveBeenCalled(); expect(JSON.stringify(saved)).not.toContain("hello world");
    const confirm = { action: "confirm", approvalId: out.approvalId, actionHash: out.actionHash, content: proposal.content };
    expect((await POST(req({ ...confirm, content: "changed" }), ctx)).status).toBe(409);
    expect((await POST(req({ ...confirm, actionHash: "wrong" }), ctx)).status).toBe(409);
    expect(m.approve).not.toHaveBeenCalled(); expect(m.write).not.toHaveBeenCalled();
    const done = await POST(req(confirm), ctx); expect(done.status).toBe(200);
    expect(m.approve).toHaveBeenCalledOnce(); expect(m.consume).toHaveBeenCalledOnce();
    expect(m.write).toHaveBeenCalledWith(expect.objectContaining({ repo: "owner/repo", branch: "main", path: "src/app.js", blob: "a".repeat(40), content: "hello world" }), "secret");
    expect((await POST(req(confirm), ctx)).status).not.toBe(200); expect(m.write).toHaveBeenCalledOnce();
  });
  it("rejects another workspace's approval", async () => {
    await POST(req(proposal), ctx); saved.workspaceId = "ws_other";
    expect((await POST(req({ action: "confirm", approvalId: "apr_1", actionHash: "hash", content: proposal.content }), ctx)).status).toBe(404);
    expect(m.write).not.toHaveBeenCalled();
  });
});
