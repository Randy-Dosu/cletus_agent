import { describe, expect, it } from "vitest";
import { createConversation, MemoryStore, registerOwner, sendMessage, toActorForTest, type LlmProvider } from "../test-helpers";

describe("chat response guidance", () => {
  it.each([ ["en", "Answer the user's question directly"], ["es", "Responde a la pregunta directamente"] ] as const)("passes helpful %s guidance to the configured model", async (language, expected) => {
    const store = new MemoryStore();
    const owner = await registerOwner(store, { email: "owner@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
    const actor = await toActorForTest(store, owner.user.id);
    const conversation = await createConversation(store, actor, { language });
    let system = "";
    const provider: LlmProvider = {
      id: "openai", label: "test", offline: false, models: ["test"],
      async chat(req) {
        system = req.messages.find((m) => m.role === "system")?.content || "";
        return { content: "A clear answer", provider: "openai", model: "test", inputTokens: 1, outputTokens: 1, finishReason: "stop", offline: false };
      },
    };
    const result = await sendMessage(store, actor, conversation.id, { content: "Hello there" }, { env: { LLM_ALLOWED_PROVIDERS: "openai" }, providers: new Map([["openai", provider]]) });
    expect(result.assistantMessage?.content).toBe("A clear answer");
    expect(system).toContain(expected);
    expect(system).toContain(language === "es" ? "ejemplos concretos o situaciones prácticas" : "concrete examples or practical scenarios");
    expect(system).toContain(language === "es" ? "ejemplos hipotéticos" : "hypothetical examples");
    expect(system).toContain(language === "es" ? "Nunca pidas" : "Never request");
  });
});
