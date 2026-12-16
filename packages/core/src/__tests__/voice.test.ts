import { describe, expect, it } from "vitest";
import {
  MemoryStore,
  allowedSpeechProviders,
  deleteVoiceAsset,
  detectLanguage,
  listVoiceAssets,
  registerOwner,
  toActorForTest,
} from "../test-helpers";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "o@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor = await toActorForTest(store, owner.user.id);
  return { store, actor };
}

describe("Phase 6 voice and multilingual", () => {
  it("allows the owner to list and delete legacy voice assets", async () => {
    const { store, actor } = await setup();
    await store.insert("voice_assets", { id: "legacy", workspaceId: actor.workspaceId, ownerId: actor.id, name: "Old sample", storagePath: "voice-assets/w/u/vce.webm", status: "approved", deletedAt: null } as never);
    expect(await listVoiceAssets(store, actor)).toHaveLength(1);
    await deleteVoiceAsset(store, actor, "legacy");
    expect(await listVoiceAssets(store, actor)).toEqual([]);
  });

  it("detects English and Spanish and limits external speech providers to the approved allowlist", () => {
    expect(detectLanguage("Hola, ¿puedes resumir este archivo mañana?")).toBe("es");
    expect(detectLanguage("Please summarise the attached contract")).toBe("en");
    const map = new Map([
      ["browser", { id: "browser", label: "browser", offline: true }],
      ["openai", { id: "openai", label: "openai", offline: false }],
    ]);
    expect(allowedSpeechProviders({}, map)).toEqual(["browser"]);
    expect(allowedSpeechProviders({ SPEECH_ALLOWED_PROVIDERS: "openai,unknown" }, map)).toEqual(["openai"]);
  });
});
