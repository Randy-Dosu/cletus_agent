import { NextResponse } from "next/server";
import {
  CONNECTOR_CATALOG,
  Permission,
  getConnector,
  googleConfigured,
  listIntegrations,
  revokeIntegration,
  sanitizeIntegration,
  saveIntegration,
  encryptTokenBundle,
} from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { appSecret } from "@/lib/env";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.INTEGRATIONS_MANAGE);
  const store = getStore();
  const integrations = await listIntegrations(store, actor);
  return NextResponse.json({
    catalog: CONNECTOR_CATALOG.map((c) => ({
      id: c.id, label: c.label, description: c.description, authType: c.authType, scopes: c.scopes,
      configured: c.authType === "token" ? true : googleConfigured(),
    })),
    integrations: integrations.map((i) => sanitizeIntegration(i)),
  });
});

/**
 * Two modes:
 *  - { connectorId, token, account? } → direct token connect (GitHub PAT; token stored encrypted)
 *  - { connectorId, startOAuth: true } → returns the Google authorize URL with a signed state
 */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.INTEGRATIONS_MANAGE);
  const body = await readJson<{ connectorId?: string; token?: string; account?: string; startOAuth?: boolean }>(req);
  if (!body.connectorId) return NextResponse.json({ error: { code: "validation_error", message: "connectorId is required" } }, { status: 400 });
  const def = getConnector(body.connectorId);
  const store = getStore();

  if (body.startOAuth) {
    const { createOAuthState, buildGoogleAuthorizeUrl } = await import("@cletus/core");
    const state = createOAuthState(appSecret(), { workspaceId: actor.workspaceId, userId: actor.id, connectorId: def.id });
    const url = buildGoogleAuthorizeUrl(def.id, state);
    return NextResponse.json({ ok: true, authorizeUrl: url });
  }

  if (def.authType === "token") {
    if (!body.token || body.token.length < 20) return NextResponse.json({ error: { code: "validation_error", message: "A valid personal access token is required" } }, { status: 400 });
    const saved = await saveIntegration(store, actor, appSecret(), {
      connectorId: def.id,
      bundle: { accessToken: body.token, refreshToken: null, expiresAt: null },
      accountEmail: body.account || null,
    });
    return NextResponse.json({ ok: true, integration: sanitizeIntegration(saved) });
  }

  return NextResponse.json({ error: { code: "validation_error", message: "OAuth connectors must use startOAuth" } }, { status: 400 });
});

/** Revoke an integration (clears stored tokens; best-effort upstream revoke). */
export const DELETE = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.INTEGRATIONS_MANAGE);
  const body = await readJson<{ id?: string }>(req);
  if (!body.id) return NextResponse.json({ error: { code: "validation_error", message: "id is required" } }, { status: 400 });
  const updated = await revokeIntegration(getStore(), actor, body.id);
  return NextResponse.json({ ok: true, integration: sanitizeIntegration(updated) });
});

export { encryptTokenBundle };
