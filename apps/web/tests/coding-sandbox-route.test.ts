import { beforeEach, describe, expect, it, vi } from "vitest";
const { auth, run } = vi.hoisted(() => ({ auth: vi.fn(), run: vi.fn() }));
vi.mock("@/lib/session", () => ({ requirePermission: auth }));
vi.mock("@/lib/coding-sandbox", () => ({ runCodeInSandbox: run }));
import { POST } from "../app/api/coding-sandbox/route";

const ctx = { params: Promise.resolve({}) };
function request(data: unknown, headers: Record<string, string> = {}) {
  return new Request("https://app.test/api/coding-sandbox", { method: "POST", headers: { host: "app.test", origin: "https://app.test", "content-type": "application/json", ...headers }, body: JSON.stringify(data) });
}
describe("sandbox endpoint security", () => {
  beforeEach(() => { auth.mockReset().mockResolvedValue({ actor: { role: "owner" } }); run.mockReset().mockResolvedValue({ output: "ok", exitCode: 0, truncated: false }); });
  it("requires owner permission", async () => {
    auth.mockResolvedValue({ actor: { role: "trusted_user" } });
    expect((await POST(request({ language: "javascript", code: "test" }), ctx)).status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });
  it("blocks cross-origin calls and unsupported languages", async () => {
    expect((await POST(request({ language: "javascript", code: "x" }, { origin: "https://evil.test" }), ctx)).status).toBe(403);
    expect((await POST(request({ language: "shell", code: "x" }), ctx)).status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });
  it("runs only the submitted snippet and returns the output", async () => {
    const res = await POST(request({ language: "python", code: "print('ok')" }), ctx);
    expect(res.status).toBe(200);
    expect(run).toHaveBeenCalledWith("python", "print('ok')");
    expect(await res.json()).toEqual({ ok: true, output: "ok", exitCode: 0, truncated: false });
  });
});
