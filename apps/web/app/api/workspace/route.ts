import { NextResponse } from "next/server";
import { updateWorkspaceSettings, getWorkspace, Permission } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requireAuth();
  const ws = await getWorkspace(getStore(), actor.workspaceId);
  return NextResponse.json({ workspace: { id: ws.id, name: ws.name, settings: ws.settings } });
});

export const PATCH = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.SETTINGS_MANAGE);
  const body = await readJson<{ monthlyBudgetUsd?: number; language?: "en" | "es"; retentionDays?: Record<string, number> }>(req);
  const ws = await updateWorkspaceSettings(getStore(), actor, body);
  return NextResponse.json({ ok: true, workspace: { id: ws.id, settings: ws.settings } });
});
