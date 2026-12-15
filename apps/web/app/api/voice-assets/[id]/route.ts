import { NextResponse } from "next/server";
import { deleteVoiceAsset, getVoiceAsset, Permission, recordAudit } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { deleteObject } from "@/lib/file-storage";

export const dynamic = "force-dynamic";

export const DELETE = withApi(async (_req, _ctx, params) => {
  const { actor } = await requirePermission(Permission.VOICE_CLONE);
  const store = getStore();
  const asset = await getVoiceAsset(store, actor, params.id);
  await deleteObject(asset.storagePath);
  await deleteVoiceAsset(store, actor, asset.id);
  await recordAudit(store, {
    workspaceId: actor.workspaceId,
    actorId: actor.id,
    action: "voice.asset_removed_storage",
    targetType: "voice_asset",
    targetId: asset.id,
    outcome: "success",
  });
  return NextResponse.json({ ok: true });
});
