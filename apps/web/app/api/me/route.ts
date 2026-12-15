import { NextResponse } from "next/server";
import { updateProfile, type Workspace } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { getAuthContext, requireAuth } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ authenticated: false });
  const store = getStore();
  const workspace = await store.get<Workspace>("workspaces", ctx.actor.workspaceId);
  return NextResponse.json({
    authenticated: true,
    serverTime: new Date().toISOString(),
    user: {
      id: ctx.user.id,
      email: ctx.user.email,
      displayName: ctx.user.displayName,
      language: ctx.user.language,
      timezone: ctx.user.timezone,
      role: ctx.user.role,
      mfaEnabled: ctx.user.mfaEnabled,
      deletionScheduledAt: ctx.user.deletionScheduledAt ?? null,
    },
    actor: ctx.actor,
    workspace: workspace ? { id: workspace.id, name: workspace.name, settings: workspace.settings } : null,
  });
});

export const PATCH = withApi(async (req) => {
  const { user } = await requireAuth();
  const body = await readJson<{ displayName?: string; language?: "en" | "es"; timezone?: string }>(req);
  const updated = await updateProfile(getStore(), user.id, body);
  return NextResponse.json({ ok: true, user: { id: updated.id, displayName: updated.displayName, language: updated.language, timezone: updated.timezone } });
});
