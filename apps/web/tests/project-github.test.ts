import { describe, expect, it, vi } from "vitest";
import { createProject, MemoryStore, Permission, registerOwner, resetRateLimitsForTest, saveIntegration, type GatewayActor, type LlmProvider } from "@cletus/core";
import { githubSnapshot, parseGithubRepo } from "../lib/projects/github";
import { configureProject, projectSupervisor } from "../lib/projects/workspace";

const secret = "test-application-encryption-secret-123";
async function setup() {
  resetRateLimitsForTest(); const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "github-project@example.org", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor: GatewayActor = { id: owner.user.id, workspaceId: owner.workspace.id, role: "owner", permissions: [] };
  const project = await createProject(store, actor, { name: "Software", description: "Student application" });
  return { store, actor, project };
}
function fetcherFor(privateRepo = false) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input)); const auth = new Headers(init?.headers).get("authorization");
    if (privateRepo && !auth) return Response.json({ message: "Not found" }, { status: 404 });
    if (url.pathname.endsWith("/commits")) return Response.json([{ sha: "abc123456", commit: { message: "Implement feature", author: { date: "2026-12-01" } } }]);
    if (url.pathname.endsWith("/issues")) return Response.json([{ number: 4, title: "Fix bug", state: "open" }, { number: 5, pull_request: {}, title: "PR", state: "open" }]);
    if (url.pathname.endsWith("/pulls")) return Response.json([{ number: 5, title: "PR", state: "open" }]);
    if (url.pathname.includes("/git/trees/")) return Response.json({ tree: [{ path: "README.md", type: "blob", size: 100 }, { path: ".env", type: "blob", size: 100 }, { path: "src/index.ts", type: "blob", size: 100 }] });
    if (url.pathname.includes("/contents/")) return Response.json({ encoding: "base64", content: Buffer.from("Example source 4111111111111111").toString("base64") });
    return Response.json({ default_branch: "main", private: privateRepo });
  });
}
describe("project repository review", () => {
  it("accepts only canonical GitHub repository URLs", () => {
    expect(parseGithubRepo("https://github.com/owner/project.git").url).toBe("https://github.com/owner/project");
    for (const url of ["http://github.com/owner/project", "https://github.com.evil.test/owner/project", "https://github.com/owner/project/issues", "https://user:pass@github.com/owner/project", "https://github.com/owner/project?q=1"]) expect(() => parseGithubRepo(url)).toThrow();
  });
  it("collects bounded activity and selected files without sending credentials or .env", async () => {
    const { store, actor } = await setup(); const fetcher = fetcherFor();
    const snapshot = await githubSnapshot(store, actor, "https://github.com/owner/project", secret, { fetcher });
    expect(snapshot.commits[0]).toContain("Implement feature"); expect(snapshot.issues).toHaveLength(1); expect(snapshot.pulls).toHaveLength(1);
    expect(snapshot.files.map((f) => f.path)).toEqual(["README.md", "src/index.ts"]);
    expect(JSON.stringify(snapshot)).not.toContain("4111111111111111");
    for (const [url, init] of fetcher.mock.calls) { expect(String(url)).not.toContain(".env"); expect(new Headers(init?.headers).has("authorization")).toBe(false); }
  });
  it("uses a private connection only for its connecting user", async () => {
    const { store, actor } = await setup(); const fetcher = fetcherFor(true);
    await saveIntegration(store, actor, secret, { connectorId: "github", bundle: { accessToken: "private-github-test-token", refreshToken: null, expiresAt: null } });
    const snapshot = await githubSnapshot(store, actor, "https://github.com/owner/private", secret, { fetcher });
    expect(snapshot.private).toBe(true);
    expect(fetcher.mock.calls.some(([, init]) => new Headers(init?.headers).get("authorization") === "Bearer private-github-test-token")).toBe(true);
    resetRateLimitsForTest(); fetcher.mockClear();
    const other: GatewayActor = { id: "other", workspaceId: actor.workspaceId, role: "trusted_user", permissions: [Permission.GITHUB_READ] };
    await expect(githubSnapshot(store, other, "https://github.com/owner/private", secret, { fetcher })).rejects.toThrow("connect your own GitHub");
    expect(fetcher.mock.calls.every(([, init]) => !new Headers(init?.headers).has("authorization"))).toBe(true);
  });
  it("supplies a fresh snapshot to the supervisor only on explicit review", async () => {
    const { store, actor, project } = await setup(); await configureProject(store, actor, project.id, "software", "https://github.com/owner/project");
    const seen: string[] = []; const fetcher = fetcherFor();
    const provider: LlmProvider = { id: "openai", label: "Test", offline: false, models: ["test"], async chat(req) { seen.push(...req.messages.map((m) => m.content)); return { content: "Assessment", provider: "openai", model: "test", inputTokens: 1, outputTokens: 1, offline: false }; } };
    const opts = { env: { LLM_ALLOWED_PROVIDERS: "openai" }, providers: new Map([["openai", provider]]) };
    await projectSupervisor(store, actor, project.id, "How is the project?", [], "en", opts);
    expect(fetcher).not.toHaveBeenCalled();
    await projectSupervisor(store, actor, project.id, "Review the repository", [], "en", opts, { secret, fetcher });
    expect(seen.join(" ")).toContain("Implement feature"); expect(seen.join(" ")).toContain("README.md"); expect(seen.join(" ")).toContain("partial and read on demand");
  });
});
