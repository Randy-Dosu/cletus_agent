import { NextResponse } from "next/server";
import {
  CletusError,
  ErrorCodes,
  VOICE_CLONE_STATEMENT,
  createVoiceAsset,
  listVoiceAssets,
  newId,
  Permission,
  recordAudit,
  type Language,
} from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { objectKey, putObject } from "@/lib/file-storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** List owner-only voice assets. */
export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.VOICE_USE);
  const assets = await listVoiceAssets(getStore(), actor);
  return NextResponse.json({
    assets: assets.map((a) => ({ id: a.id, name: a.name, language: a.language, purpose: a.purpose, durationSeconds: a.durationSeconds, status: a.status, ownershipConfirmed: a.ownershipConfirmed, consentRecord: a.consentRecord, createdAt: a.createdAt })),
    statement: VOICE_CLONE_STATEMENT,
  });
});

/** Upload an owner voice sample. Owner-only, explicit ownership confirmation, private storage. */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.VOICE_CLONE);
  if (actor.role !== "owner") throw new CletusError(ErrorCodes.FORBIDDEN, "Voice cloning is owner-only", 403);
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: { code: "validation_error", message: "multipart/form-data required" } }, { status: 400 });
  const audio = form.get("audio");
  if (!(audio instanceof File)) return NextResponse.json({ error: { code: "validation_error", message: "audio field is required" } }, { status: 400 });
  if (audio.size > 25 * 1024 * 1024) return NextResponse.json({ error: { code: "quota_exceeded", message: "Sample exceeds 25 MB" } }, { status: 413 });
  const ownershipConfirmed = String(form.get("ownershipConfirmed") || "") === "true";
  const consentName = String(form.get("consentName") || "");
  const name = String(form.get("name") || "Owner voice");
  const language = (String(form.get("language") || "en") === "es" ? "es" : "en") as Language;
  if (!ownershipConfirmed) throw new CletusError(ErrorCodes.VALIDATION, "You must confirm the sample is your own voice");

  const buf = Buffer.from(await audio.arrayBuffer());
  const assetId = newId("vce");
  const key = `voice-assets/${actor.workspaceId}/${actor.id}/${assetId}.webm`;
  await putObject(key, new Uint8Array(buf));
  void objectKey; // keys are fixed under the owner-only bucket prefix for voice assets

  const asset = await createVoiceAsset(getStore(), actor, {
    name,
    language,
    purpose: "owner voice for TTS",
    storagePath: key,
    mime: audio.type || "audio/webm",
    durationSeconds: null,
    ownershipConfirmed: true,
    consentName: consentName || "owner",
  });
  await recordAudit(getStore(), {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "voice.asset_uploaded",
    targetType: "voice_asset",
    targetId: asset.id,
    outcome: "success",
  });
  return NextResponse.json({ ok: true, asset: { id: asset.id, name: asset.name, status: asset.status, language: asset.language } });
});
