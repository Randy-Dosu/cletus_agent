import { describe, expect, it } from "vitest";
import { ErrorCodes, MemoryStore, registerOwner, type GatewayActor, type LlmProvider, type ResearchSource } from "@cletus/core";
import { createResearchAnswer } from "../lib/research/answer";

const source: ResearchSource = { id: "s1", url: "https://example.com/", finalUrl: "https://example.com/", domain: "example.com", title: "Energy", retrievedAt: "2026-12-15T00:00:00Z", status: 200, excerpt: "Solar panels generate electricity from sunlight.", robotsAllowed: true, untrusted: true };
async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "research@example.org", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor: GatewayActor = { id: owner.user.id, workspaceId: owner.workspace.id, role: "owner", permissions: [] };
  return { store, actor };
}

describe("two-pass research", () => {
  it("runs an overview then a specific answer through the same configured provider, with original sources in both", async () => {
    const { store, actor } = await setup();
    const calls: Array<{ purpose: string; messages: string[] }> = [];
    const provider: LlmProvider = { id: "openai", label: "Example", offline: false, models: ["test"], async chat(req) {
      calls.push({ purpose: req.purpose, messages: req.messages.map((m) => m.content) });
      return { content: calls.length === 1 ? "Overview from source [1]." : "Detailed answer [1].", provider: "openai", model: "test", inputTokens: 10, outputTokens: 10, offline: false };
    } };
    const answer = await createResearchAnswer(store, actor, "Explain solar energy", [source], "en", { env: { LLM_ALLOWED_PROVIDERS: "openai" }, providers: new Map([["openai", provider]]) });
    expect(answer).toBe("Detailed answer [1].");
    expect(calls.map((c) => c.purpose)).toEqual(["research.overview", "research.detail"]);
    expect(calls[0].messages.join(" ")).toContain(source.excerpt);
    expect(calls[1].messages.join(" ")).toContain(source.excerpt);
    expect(calls[1].messages.join(" ")).toContain("Overview from source [1].");
    expect(calls[1].messages.join(" ")).toContain("not a source");
    expect(await store.list("usage", { workspaceId: actor.workspaceId })).toHaveLength(2);
    expect(await store.list("approvals", { workspaceId: actor.workspaceId })).toHaveLength(0);
  });

  it("does not return the draft as if detailed research succeeded if the second call fails", async () => {
    const { store, actor } = await setup();
    let calls = 0;
    const provider: LlmProvider = { id: "openai", label: "Example", offline: false, models: ["test"], async chat() {
      if (++calls === 2) throw new Error("unavailable");
      return { content: "Overview [1]", provider: "openai", model: "test", inputTokens: 1, outputTokens: 1, offline: false };
    } };
    await expect(createResearchAnswer(store, actor, "Explain solar energy", [source], "en", { env: { LLM_ALLOWED_PROVIDERS: "openai" }, providers: new Map([["openai", provider]]) })).rejects.toMatchObject({ code: ErrorCodes.INTERNAL });
    expect(calls).toBe(2);
    expect(await store.list("usage", { workspaceId: actor.workspaceId })).toHaveLength(1);
  });
});
