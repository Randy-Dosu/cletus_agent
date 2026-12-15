import { NextResponse } from "next/server";
import {
  allowedSpeechProviders,
  buildSpeechProviders,
  CletusError,
  detectLanguage,
  ErrorCodes,
  Permission,
  recordAudit,
  type Language,
} from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Speech-to-text. Policy: transcripts are sensitive. External speech providers require an
 * owner-approved allowlist (SPEECH_ALLOWED_PROVIDERS). Without one, only the browser's
 * on-device speech recognition is used (handled client-side; this endpoint refuses external upload).
 */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.VOICE_USE);
  const providers = buildSpeechProviders(process.env);
  const allowed = allowedSpeechProviders(process.env, providers);
  const external = allowed.filter((p) => p !== "browser");
  if (external.length === 0) {
    throw new CletusError(
      ErrorCodes.POLICY_UNAVAILABLE,
      "No external speech provider is approved. Use the browser's on-device speech input instead.",
      403,
    );
  }
  const provider = providers.get(external[0])!;
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: { code: "validation_error", message: "multipart/form-data required" } }, { status: 400 });
  const audio = form.get("audio");
  if (!(audio instanceof File)) return NextResponse.json({ error: { code: "validation_error", message: "audio field is required" } }, { status: 400 });
  if (audio.size > 25 * 1024 * 1024) return NextResponse.json({ error: { code: "quota_exceeded", message: "Audio exceeds 25 MB" } }, { status: 413 });
  const requested = String(form.get("language") || "auto");
  const buf = Buffer.from(await audio.arrayBuffer());
  const language: Language = requested === "en" || requested === "es" ? requested : "en";
  const result = await provider.transcribe!(buf, audio.type || "audio/webm", language);
  const detected = requested === "auto" ? detectLanguage(result.text) : language;
  await recordAudit(getStore(), {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "voice.transcribed",
    targetType: "speech",
    policyDecision: "allowed",
    outcome: "success",
    detail: { provider: provider.id, language: detected },
  });
  return NextResponse.json({ ok: true, text: result.text, language: detected, provider: provider.id });
});
