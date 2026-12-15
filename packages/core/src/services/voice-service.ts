import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import type { GatewayActor } from "../llm/gateway";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission, type Language, type VoiceAsset } from "../types";
import { recordAudit } from "./audit-service";

export const VOICE_CLONE_STATEMENT =
  "I confirm that this audio sample is my own voice, that I own it, and that I consent to Cletus storing it privately for owner-only voice generation. I will not use it for deception or impersonation.";

/** Voice cloning is owner-only, requires explicit ownership confirmation and is private to the owner. */
export async function createVoiceAsset(
  store: Store,
  actor: GatewayActor,
  input: {
    name: string;
    language?: Language;
    purpose?: string;
    storagePath: string;
    mime: string;
    durationSeconds?: number | null;
    ownershipConfirmed: boolean;
    consentName: string;
    provider?: string | null;
  },
): Promise<VoiceAsset> {
  if (actor.role !== "owner" || !can(actor, Permission.VOICE_CLONE)) {
    throw new CletusError(ErrorCodes.FORBIDDEN, "Voice cloning is available to the workspace owner only", 403);
  }
  if (!input.ownershipConfirmed) {
    throw new CletusError(ErrorCodes.VALIDATION, "Explicit confirmation that the sample is your own voice is required");
  }
  if (!input.consentName?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Name confirming consent is required");
  if (!input.name?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Asset name is required");
  const ts = nowIso();
  const asset: VoiceAsset = {
    id: newId("vce"),
    workspaceId: actor.workspaceId,
    ownerId: actor.id,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    name: input.name.trim().slice(0, 120),
    language: input.language === "es" ? "es" : "en",
    purpose: (input.purpose || "owner voice for TTS").slice(0, 200),
    storagePath: input.storagePath,
    mime: input.mime,
    durationSeconds: input.durationSeconds ?? null,
    ownershipConfirmed: true,
    consentRecord: { confirmedByName: input.consentName.trim(), confirmedAt: ts, statement: VOICE_CLONE_STATEMENT },
    provider: input.provider ?? null,
    status: "approved",
  };
  await store.insert("voice_assets", asset);
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "voice.asset_created",
    targetType: "voice_asset",
    targetId: asset.id,
    outcome: "success",
    detail: { language: asset.language, consent: true },
  });
  return asset;
}

/** Voice assets are owner-only: even other workspace members cannot list or read them. */
export async function listVoiceAssets(store: Store, actor: GatewayActor): Promise<VoiceAsset[]> {
  if (actor.role !== "owner") return [];
  const assets = await store.list<VoiceAsset>("voice_assets", { ownerId: actor.id });
  return assets.filter((a) => !a.deletedAt);
}

export async function getVoiceAsset(store: Store, actor: GatewayActor, assetId: string): Promise<VoiceAsset> {
  const asset = await store.get<VoiceAsset>("voice_assets", assetId);
  if (!asset || asset.deletedAt) throw new CletusError(ErrorCodes.NOT_FOUND, "Voice asset not found", 404);
  if (asset.ownerId !== actor.id || actor.role !== "owner") throw new CletusError(ErrorCodes.FORBIDDEN, "Voice assets are private to the owner", 403);
  return asset;
}

export async function deleteVoiceAsset(store: Store, actor: GatewayActor, assetId: string): Promise<{ deleted: boolean }> {
  const asset = await getVoiceAsset(store, actor, assetId);
  await store.update<VoiceAsset>("voice_assets", asset.id, { deletedAt: nowIso(), status: "deleted" });
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "voice.asset_deleted",
    targetType: "voice_asset",
    targetId: asset.id,
    outcome: "success",
  });
  return { deleted: true };
}

/** Language selection and detection (English / Spanish). */
export function detectLanguage(text: string): Language {
  const spanishHints = /\b(hola|gracias|por favor|cómo|qué|cuándo|dónde|buenos|buenas|necesito|quiero|puedes|mañana|hoy|archivo|tarea|resumen)\b/i;
  const accents = /[ñáéíóúü¿¡]/i;
  if (accents.test(text)) return "es";
  if (spanishHints.test(text)) return "es";
  return "en";
}

export interface SpeechProvider {
  id: string;
  label: string;
  transcribe?: (audio: Buffer, mime: string, language: Language) => Promise<{ text: string }>;
  synthesize?: (text: string, language: Language) => Promise<{ audio: Buffer; mime: string }>;
  offline: boolean;
}

export function buildSpeechProviders(env: Record<string, string | undefined> = process.env): Map<string, SpeechProvider> {
  const map = new Map<string, SpeechProvider>();
  // Browser fallback is handled client-side (SpeechRecognition / SpeechSynthesis). It transfers no audio off-device.
  map.set("browser", { id: "browser", label: "Browser speech (on-device)", offline: true });
  if (env.OPENAI_API_KEY) {
    map.set("openai", {
      id: "openai",
      label: "OpenAI audio",
      offline: false,
      async transcribe(audio, mime, language) {
        const form = new FormData();
        form.append("file", new Blob([new Uint8Array(audio)], { type: mime || "audio/webm" }), "audio.webm");
        form.append("model", env.SPEECH_STT_MODEL || "whisper-1");
        form.append("language", language);
        const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
          method: "POST",
          headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` },
          body: form,
        });
        if (!res.ok) throw new CletusError(ErrorCodes.INTERNAL, `Speech provider failed: ${res.status}`, 502);
        const data = (await res.json()) as { text?: string };
        return { text: data.text || "" };
      },
      async synthesize(text, language) {
        const res = await fetch("https://api.openai.com/v1/audio/speech", {
          method: "POST",
          headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ model: env.SPEECH_TTS_MODEL || "gpt-4o-mini-tts", voice: env.SPEECH_TTS_VOICE || "alloy", input: text, language }),
        });
        if (!res.ok) throw new CletusError(ErrorCodes.INTERNAL, `Speech provider failed: ${res.status}`, 502);
        const buf = Buffer.from(await res.arrayBuffer());
        return { audio: buf, mime: "audio/mpeg" };
      },
    });
  }
  return map;
}

export function allowedSpeechProviders(env: Record<string, string | undefined>, providers: Map<string, SpeechProvider>): string[] {
  const explicit = (env.SPEECH_ALLOWED_PROVIDERS || env.SPEECH_PROVIDER || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (explicit.length === 0) return ["browser"];
  return explicit.filter((p) => providers.has(p));
}
