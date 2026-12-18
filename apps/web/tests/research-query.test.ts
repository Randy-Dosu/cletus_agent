import { describe, expect, it } from "vitest";
import { ErrorCodes, MemoryStore, registerOwner, type GatewayActor, type LlmProvider } from "@cletus/core";
import { makeResearchQuery } from "../lib/research/query";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "query@example.org", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor: GatewayActor = { id: owner.user.id, workspaceId: owner.workspace.id, role: "owner", permissions: [] };
  return { store, actor };
}

describe("research search-query preparation", () => {
  it("uses the configured provider to make a concise query, preserving the user's full request in the prompt", async () => {
    const { store, actor } = await setup();
    const original = "Assess this business idea and how to make it work, taking Ghanaian economy and culture into consideration.";
    const seen: string[] = [];
    const provider: LlmProvider = { id: "openai", label: "Test", offline: false, models: ["test"], async chat(req) {
      seen.push(...req.messages.map((m) => m.content));
      return { content: '"Ghana business viability economy culture"', provider: "openai", model: "test", inputTokens: 10, outputTokens: 10, offline: false };
    } };
    const result = await makeResearchQuery(store, actor, original, "en", { env: { LLM_ALLOWED_PROVIDERS: "openai" }, providers: new Map([["openai", provider]]) });
    expect(result).toBe("Ghana business viability economy culture");
    expect(seen).toContain(original);
    expect(seen[0]).toContain("geography");
    expect(await store.list("usage", { workspaceId: actor.workspaceId })).toHaveLength(1);
  });

  it("does not send restricted secrets to the provider", async () => {
    const { store, actor } = await setup(); let calls = 0;
    const provider: LlmProvider = { id: "openai", label: "Test", offline: false, models: ["test"], async chat() { calls++; throw new Error("unexpected"); } };
    const secret = ["sk", "proj", "B".repeat(30)].join("-");
    await expect(makeResearchQuery(store, actor, `Investigate ${secret}`, "en", { env: { LLM_ALLOWED_PROVIDERS: "openai" }, providers: new Map([["openai", provider]]) })).rejects.toMatchObject({ code: ErrorCodes.RESTRICTED_SECRET_BLOCKED });
    expect(calls).toBe(0);
  });
});
