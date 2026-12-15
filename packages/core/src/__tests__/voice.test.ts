import { describe, expect, it } from "vitest";
import {
  ErrorCodes,
  MemoryStore,
  acceptInvitation,
  allowedSpeechProviders,
  createVoiceAsset,
  deleteVoiceAsset,
  detectLanguage,
  inviteTrustedUser,
  listVoiceAssets,
  registerOwner,
  toActorForTest,
  VOICE_CLONE_STATEMENT,
} from "../test-helpers";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "o@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor = await toActorForTest(store, owner.user.id);
  return { store, actor };
}

const baseInput = {
  name: "My voice",
  storagePath: "voice-assets/w/u/vce.webm",
  mime: "audio/webm",
  ownershipConfirmed: true,
  consentName: "Owner Name",
};

describe("Phase 6 voice and multilingual", () => {
  it("creates an owner voice asset with an explicit consent record", async () => {
    const { store, actor } = await setup();
    const asset = await createVoiceAsset(store, actor, baseInput);
    expect(asset.status).toBe("approved");
    expect(asset.ownershipConfirmed).toBe(true);
    expect(asset.consentRecord.confirmedByName).toBe("Owner Name");
    expect(asset.consentRecord.statement).toBe(VOICE_CLONE_STATEMENT);
    const list = await listVoiceAssets(store, actor);
    expect(list.length).toBe(1);
  });

  it("refuses voice cloning without explicit ownership confirmation", async () => {
    const { store, actor } = await setup();
    await expect(createVoiceAsset(store, actor, { ...baseInput, ownershipConfirmed: false })).rejects.toMatchObject({ code: ErrorCodes.VALIDATION });
  });

  it("non-owner trusted users cannot clone voice or even list owner voice assets", async () => {
    const { store, actor } = await setup();
    await createVoiceAsset(store, actor, baseInput);
    const { token } = await inviteTrustedUser(store, actor, { email: "t@g.co", permissions: ["voice.use", "voice.clone"] });
    const accepted = await acceptInvitation(store, { token, displayName: "Trusted", password: "AnotherLongPass123" });
    const trusted = await toActorForTest(store, accepted.user.id);
    expect(trusted.role).toBe("trusted_user");
    await expect(createVoiceAsset(store, trusted, baseInput)).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
    expect(await listVoiceAssets(store, trusted)).toEqual([]);
  });

  it("deleting a voice asset removes it from the owner list", async () => {
    const { store, actor } = await setup();
    const asset = await createVoiceAsset(store, actor, baseInput);
    await deleteVoiceAsset(store, actor, asset.id);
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
