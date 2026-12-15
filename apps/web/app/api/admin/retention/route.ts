import { NextResponse } from "next/server";
import { Permission, runRetention } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Retention scan (dry-run unless { execute: true }). Owner-only. */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.SETTINGS_MANAGE);
  const body = await readJson<{ execute?: boolean; retentionDays?: Record<string, number> }>(req).catch(() => ({} as { execute?: boolean; retentionDays?: Record<string, number> }));
  const plan = await runRetention(getStore(), actor, { dryRun: body.execute !== true, retentionDays: body.retentionDays });
  return NextResponse.json({ ok: true, plan });
});
