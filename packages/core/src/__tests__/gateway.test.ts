import { describe, expect, it, vi } from "vitest";
import {
  ErrorCodes,
  MemoryStore,
  runGateway,
  registerOwner,
  toActorForTest,
  type GatewayActor,
  type LlmProvider,
  type Workspace,
} from "../test-helpers";

const SECRET = "test-secret-for-approvals-0123456789";

/** Fake external provider that records every request it receives. */
function fakeProvider(id = "openai"): { provider: LlmProvider; calls: Array<{ messages: string[] }> } {
  const calls: Array<{ messages: string[] }> = [];
  const provider: LlmProvider = {
    id,
    label: id,
    offline: false,
    models: ["test-model"],
    async chat(req) {
      calls.push({ messages: req.messages.map((m) => m.content) });
      return {
        content: "external reply",
        provider: id,
        model: req.model,
        inputTokens: 100,
        outputTokens: 20,
        finishReason: "stop",
        offline: false,
      };
    },
  };
  return { provider, calls };
}

async function setup(env: Record<string, string | undefined> = {}) {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "owner@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor: GatewayActor = { ...(await toActorForTest(store, owner.user.id)) };
  return { store, owner, actor };
}

describe("LLM privacy gateway", () => {
  it("auto-allows public/non-sensitive content to an approved provider", async () => {
    const { store, actor } = await setup();
    const { provider, calls } = fakeProvider();
    const providers = new Map<string, LlmProvider>([["openai", provider], ["offline", { id: "offline", label: "off", offline: true, models: ["m"], async chat() { throw new Error("offline should not be called"); } }]]);
    const env = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "openai" };
    const res = await runGateway(
      store,
      { actor, purpose: "file.ask", messages: [{ role: "user", content: "Summarise the public press release about the city library opening hours." }] },
      { providers, env },
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.decision).toBe("auto_allowed");
    expect(calls.length).toBe(1);
  });

  it("sends sensitive and unknown direct chats without approval", async () => {
    const { store, actor } = await setup();
    const { provider, calls } = fakeProvider();
    const providers = new Map<string, LlmProvider>([["openai", provider]]);
    const env = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "openai" };
    for (const content of ["My salary and bank balance are private.", "Quarterly figures for project Orion: 42, 51, 39."]) {
      const result = await runGateway(store, { actor, purpose: "chat.reply", messages: [{ role: "user", content }] }, { providers, env });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.decision).toBe("auto_allowed");
    }
    expect(calls).toHaveLength(2);
    expect(await store.list("approvals", { workspaceId: actor.workspaceId })).toHaveLength(0);
  });

  it("still blocks secrets in direct chats", async () => {
    const { store, actor } = await setup();
    const { provider, calls } = fakeProvider();
    const secretValue = ["sk", "proj", "B".repeat(30)].join("-");
    await expect(runGateway(store, { actor, purpose: "chat.reply", messages: [{ role: "user", content: `My key is ${secretValue}` }] }, { providers: new Map([["openai", provider]]), env: { LLM_ALLOWED_PROVIDERS: "openai" } })).rejects.toMatchObject({ code: ErrorCodes.RESTRICTED_SECRET_BLOCKED });
    expect(calls).toHaveLength(0);
  });

  it.each(["file.ask", "research.summarize", "prep.lesson", "prep.quiz"])("sends sensitive %s requests without approval", async (purpose) => {
    const { store, actor } = await setup();
    const { provider, calls } = fakeProvider();
    const result = await runGateway(store, { actor, purpose, sourceClassification: "sensitive", messages: [{ role: "user", content: "My bank account balance and salary details." }] }, { providers: new Map([["openai", provider]]), env: { LLM_ALLOWED_PROVIDERS: "openai" } });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(await store.list("approvals", { workspaceId: actor.workspaceId })).toHaveLength(0);
    expect(await store.list("usage", { workspaceId: actor.workspaceId })).toHaveLength(1);
  });

  it("blocks restricted secrets even after an approval attempt", async () => {
    const { store, actor } = await setup();
    const { provider, calls } = fakeProvider();
    const providers = new Map<string, LlmProvider>([["openai", provider]]);
    const env = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "openai" };
    const secretValue = ["sk", "proj", "B".repeat(30)].join("-");
    await expect(
      runGateway(store, { actor, purpose: "file.ask", messages: [{ role: "user", content: `Here is my key ${secretValue} please use it` }] }, { providers, env }),
    ).rejects.toMatchObject({ code: ErrorCodes.RESTRICTED_SECRET_BLOCKED });
    expect(calls.length).toBe(0);
    // Even with a fabricated approval id, the gateway rejects before touching approvals/providers
    await expect(
      runGateway(store, { actor, purpose: "file.ask", approvalId: "apr_fake", messages: [{ role: "user", content: `my password is hunter2 and key ${secretValue}` }] }, { providers, env }),
    ).rejects.toMatchObject({ code: ErrorCodes.RESTRICTED_SECRET_BLOCKED });
    expect(calls.length).toBe(0);
    const logged = await store.list("llm_calls", { workspaceId: actor.workspaceId });
    expect(logged.some((c) => (c as { decision?: string }).decision === "blocked_secret")).toBe(true);
  });

  it("fails closed when the policy service is unavailable", async () => {
    const { store, actor } = await setup();
    const { provider, calls } = fakeProvider();
    const providers = new Map<string, LlmProvider>([["openai", provider]]);
    const env = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "openai" };
    await expect(
      runGateway(store, { actor, purpose: "file.ask", messages: [{ role: "user", content: "Public press release summary" }] }, { providers, env, policyAvailable: false }),
    ).rejects.toMatchObject({ code: ErrorCodes.POLICY_UNAVAILABLE });
    expect(calls.length).toBe(0);
  });

  it("denies providers not on the owner allowlist", async () => {
    const { store, actor } = await setup();
    const { provider, calls } = fakeProvider();
    const providers = new Map<string, LlmProvider>([["openai", provider]]);
    const env = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "anthropic" };
    await expect(
      runGateway(store, { actor, purpose: "file.ask", provider: "openai", messages: [{ role: "user", content: "Public press release summary" }] }, { providers, env }),
    ).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
    expect(calls.length).toBe(0);
  });

  it("stops at the monthly budget ceiling", async () => {
    const { store, actor, owner } = await setup();
    const ws = await store.get<Workspace>("workspaces", owner.workspace.id);
    await store.update<Workspace>("workspaces", ws!.id, { settings: { ...ws!.settings, monthlyBudgetUsd: 0.000001 } });
    const { provider } = fakeProvider();
    const providers = new Map<string, LlmProvider>([["openai", provider]]);
    const env = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "openai" };
    const nowIso = new Date().toISOString();
    await store.insert("usage", {
      id: "usg_existing", workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: nowIso, updatedAt: nowIso, deletedAt: null,
      actorId: actor.id, provider: "openai", model: "test-model", kind: "llm", inputTokens: 5000, outputTokens: 5000, estimatedCostUsd: 1, correlationId: null,
    } as never);
    await expect(
      runGateway(store, { actor, purpose: "file.ask", messages: [{ role: "user", content: "Public press release summary." }] }, { providers, env }),
    ).rejects.toMatchObject({ code: ErrorCodes.BUDGET_EXHAUSTED });
  });

  it("minimises PII before sending to the provider", async () => {
    const { store, actor } = await setup();
    const { provider, calls } = fakeProvider();
    const providers = new Map<string, LlmProvider>([["openai", provider]]);
    const env = { CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "openai" };
    const result = await runGateway(store, { actor, purpose: "file.ask", messages: [{ role: "user", content: "Contact bob@example.com about my private invoice." }] }, { providers, env });
    expect(result.ok).toBe(true);
    expect(calls.length).toBe(1);
    expect(calls[0].messages.join("\n")).not.toContain("bob@example.com");
    expect(calls[0].messages.join("\n")).toContain("[email]");
  });

  it("sends unknown content without approval", async () => {
    const { store, actor } = await setup();
    const { provider, calls } = fakeProvider();
    const res = await runGateway(store, { actor, purpose: "file.ask", messages: [{ role: "user", content: "Quarterly figures for project Orion: 42, 51, 39." }] }, { providers: new Map([["openai", provider]]), env: { LLM_ALLOWED_PROVIDERS: "openai" } });
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(await store.list("approvals", { workspaceId: actor.workspaceId })).toHaveLength(0);
  });
});
