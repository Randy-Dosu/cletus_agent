import { NextResponse } from "next/server";
import { allowedSpeechProviders, buildSpeechProviders, CletusError, ErrorCodes, Permission, detectLanguage, recordAudit } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Text-to-speech via an owner-approved provider. Falls back to browser SpeechSynthesis on the client. */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.VOICE_USE);
  const body = await readJson<{ text?: string; language?: "en" | "es" | "auto" }>(req);
  if (!body.text || body.text.length > 5000) {
    return NextResponse.json({ error: { code: "validation_error", message: "text is required (max 5000 chars)" } }, { status: 400 });
  }
  const providers = buildSpeechProviders(process.env);
  const allowed = allowedSpeechProviders(process.env, providers).filter((p) => p !== "browser");
  if (allowed.length === 0) {
    throw new CletusError(ErrorCodes.POLICY_UNAVAILABLE, "No external speech provider is approved. Use browser speech synthesis.", 403);
  }
  const provider = providers.get(allowed[0])!;
  const language = body.language === "en" || body.language === "es" ? body.language : detectLanguage(body.text);
  const out = await provider.synthesize!(body.text, language);
  await recordAudit(getStore(), {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "voice.synthesized",
    targetType: "speech",
    policyDecision: "allowed",
    outcome: "success",
    detail: { provider: provider.id, language, characters: body.text.length },
  });
  return new NextResponse(new Uint8Array(out.audio), {
    status: 200,
    headers: { "content-type": out.mime, "cache-control": "no-store" },
  });
});
