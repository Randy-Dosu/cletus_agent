import { NextResponse } from "next/server";
import { Permission, createBackup, providerHealth, costLatencySummary, verifyBackup, restoreBackup, type BackupBundle } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** GET: backup download (workspace scoped) + provider health + cost/latency summary. Owner-only. */
export const GET = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.SETTINGS_MANAGE);
  const url = new URL(req.url);
  const store = getStore();
  if (url.searchParams.get("download") === "1") {
    const bundle = await createBackup(store, [actor.workspaceId]);
    const check = verifyBackup(bundle);
    return NextResponse.json({ ok: true, verified: check.ok, bundle });
  }
  return NextResponse.json({
    ok: true,
    providers: providerHealth(process.env),
    cost: await costLatencySummary(store, actor.workspaceId),
  });
});

/** POST { action: "restore", bundle } → verify checksum and restore into this workspace. Owner-only, requires confirmation. */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.SETTINGS_MANAGE);
  const body = await readJson<{ action?: string; bundle?: BackupBundle; confirm?: string }>(req);
  if (body.action !== "restore" || !body.bundle) {
    return NextResponse.json({ error: { code: "validation_error", message: "action=restore and bundle are required" } }, { status: 400 });
  }
  if (body.confirm !== "RESTORE") {
    return NextResponse.json({ error: { code: "validation_error", message: 'Type RESTORE in confirm to proceed' } }, { status: 400 });
  }
  const out = await restoreBackup(getStore(), body.bundle, { workspaceIds: [actor.workspaceId], requireEmpty: false });
  return NextResponse.json({ ok: true, ...out });
});
