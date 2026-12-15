import { NextResponse } from "next/server";
import { buildProviders, resolveAllowedProviders, updateWorkspaceSettings, getWorkspace, Permission } from "@cletus/core";
import { getConfig } from "@/lib/env";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requireAuth, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requireAuth();
  const ws = await getWorkspace(getStore(), actor.workspaceId);
  // Allowed providers for the picker (id + models). Never exposes keys.
  const providers = buildProviders(process.env);
  const cfg = getConfig();
  const allowed = resolveAllowedProviders({ llmAllowedProviders: cfg.llmAllowedProviders, llmPrimaryProvider: cfg.llmPrimaryProvider, providers });
  const catalog = allowed
    .map((id) => providers.get(id))
    .filter(Boolean)
    .map((p) => ({ id: p!.id, label: p!.label, models: p!.models, offline: p!.offline }));
  return NextResponse.json({ workspace: { id: ws.id, name: ws.name, settings: ws.settings }, providers: catalog });
});

export const PATCH = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.SETTINGS_MANAGE);
  const body = await readJson<{ monthlyBudgetUsd?: number; language?: "en" | "es"; retentionDays?: Record<string, number>; defaultProvider?: string | null; defaultModel?: string | null }>(req);
  if (body.defaultProvider) {
    // Only an owner-allowed provider may be chosen.
    const providers = buildProviders(process.env);
    const cfg = getConfig();
    const allowed = resolveAllowedProviders({ llmAllowedProviders: cfg.llmAllowedProviders, llmPrimaryProvider: cfg.llmPrimaryProvider, providers });
    if (!allowed.includes(body.defaultProvider)) {
      return NextResponse.json({ error: { code: "validation_error", message: "That provider is not on the owner-approved allowlist" } }, { status: 400 });
    }
  }
  const ws = await updateWorkspaceSettings(getStore(), actor, body);
  return NextResponse.json({ ok: true, workspace: { id: ws.id, settings: ws.settings } });
});
