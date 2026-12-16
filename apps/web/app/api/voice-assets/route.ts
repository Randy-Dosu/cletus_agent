import { NextResponse } from "next/server";
import { listVoiceAssets, Permission } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Retain read-only access to older samples so owners can delete them.
export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.VOICE_USE);
  const assets = await listVoiceAssets(getStore(), actor);
  return NextResponse.json({ assets: assets.map((a) => ({ id: a.id, name: a.name, language: a.language, status: a.status, createdAt: a.createdAt })) });
});
