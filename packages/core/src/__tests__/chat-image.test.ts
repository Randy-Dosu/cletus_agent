import { describe, expect, it, vi } from "vitest";
import { createConversation, MemoryStore, registerOwner, sendMessage, toActorForTest, type LlmProvider } from "../test-helpers";
import { validateChatImage } from "../services/conversation-service";
import { OpenAiCompatibleProvider, AnthropicProvider, OfflineProvider } from "../llm/providers";

const image = { mediaType: "image/png" as const, data: Buffer.from([137,80,78,71,13,10,26,10,1]).toString("base64") };

describe("image chat", () => {
  it("validates image signatures and size", () => {
    expect(() => validateChatImage(image)).not.toThrow();
    expect(() => validateChatImage({ ...image, mediaType: "image/jpeg" })).toThrow();
    expect(() => validateChatImage({ ...image, data: "not base64!" })).toThrow();
    expect(() => validateChatImage({ ...image, data: "A".repeat(2_800_004) })).toThrow();
  });
  it("passes an image through the gateway once without retaining its bytes", async () => {
    const store = new MemoryStore();
    const owner = await registerOwner(store, { email: "owner@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
    const actor = await toActorForTest(store, owner.user.id);
    const conversation = await createConversation(store, actor);
    const seen: unknown[] = [];
    const provider: LlmProvider = { id: "openai", label: "test", offline: false, models: ["test"], async chat(req) {
      seen.push(req.messages); return { content: "review", provider: "openai", model: "test", inputTokens: 1, outputTokens: 1, offline: false };
    } };
    const options = { env: { LLM_ALLOWED_PROVIDERS: "openai" }, providers: new Map([["openai", provider]]) };
    const result = await sendMessage(store, actor, conversation.id, { content: "Review", image }, options);
    expect(result.assistantMessage?.content).toBe("review");
    expect(JSON.stringify(seen[0])).toContain(image.data);
    expect(JSON.stringify(await store.list("messages", { conversationId: conversation.id }))).not.toContain(image.data);
    await sendMessage(store, actor, conversation.id, { content: "Follow up" }, options);
    expect(JSON.stringify(seen[1])).not.toContain(image.data);
  });
  it("encodes image content for compatible providers and rejects offline mode", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }], content: [{ type: "text", text: "ok" }] }), { status: 200 }));
    try {
      const req = { provider: "test", model: "test", messages: [{ role: "user" as const, content: "review", image }], purpose: "chat.reply", classification: "sensitive" as const };
      await new OpenAiCompatibleProvider({ id: "openai", label: "test", baseUrl: "https://example.test", apiKey: "test", models: ["test"] }).chat(req);
      const openaiBody = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
      expect(openaiBody.messages[0].content[1].image_url.url).toBe(`data:image/png;base64,${image.data}`);
      await new AnthropicProvider({ apiKey: "test", models: ["test"], baseUrl: "https://example.test" }).chat(req);
      const anthropicBody = JSON.parse(String(fetcher.mock.calls[1][1]?.body));
      expect(anthropicBody.messages[0].content[1].source.data).toBe(image.data);
      await expect(new OfflineProvider().chat(req)).rejects.toThrow("unavailable");
    } finally { fetcher.mockRestore(); }
  });
});
