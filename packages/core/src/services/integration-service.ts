import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso, randomToken, safeEqual, sha256Hex } from "../ids";
import { decryptSecret, encryptSecret } from "../crypto";
import type { GatewayActor } from "../llm/gateway";
import { fetchWithPolicy, type FetchPolicyOptions } from "../net/outbound";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission, type Integration } from "../types";
import { recordAudit } from "./audit-service";

/**
 * Phase 8 — Connector framework (connector SDK).
 *
 * Rules:
 *  - OAuth authorization-code flow with narrow, per-connector scopes and a signed state value.
 *  - Tokens are encrypted at rest (AES-256-GCM via encryptSecret) and never returned by APIs or logs.
 *  - Refresh tokens are rotated when the provider issues a new one; revoke clears the stored bundle.
 *  - Every outbound API call goes through fetchWithPolicy (SSRF + rate limits + size caps + audit).
 *  - External writes ALWAYS require an approval bound to the exact destination + content.
 */

export interface ConnectorScope {
  scope: string;
  label: string;
  access: "read" | "write";
}

export interface ConnectorDefinition {
  id: string;
  label: string;
  description: string;
  authType: "oauth2" | "token";
  /** Narrow scopes requested by default. */
  scopes: ConnectorScope[];
  apiDomains: string[];
  authUrl?: string;
  tokenUrl?: string;
  authorizeParams?: Record<string, string>;
}

export const CONNECTOR_CATALOG: ConnectorDefinition[] = [
  {
    id: "google_calendar",
    label: "Google Calendar",
    description: "Read upcoming events and create events after explicit approval.",
    authType: "oauth2",
    scopes: [
      { scope: "https://www.googleapis.com/auth/calendar.readonly", label: "Read calendar events", access: "read" },
      { scope: "https://www.googleapis.com/auth/calendar.events", label: "Create calendar events", access: "write" },
    ],
    apiDomains: ["www.googleapis.com", "oauth2.googleapis.com", "accounts.google.com"],
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    authorizeParams: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
  },
  {
    id: "gmail",
    label: "Gmail",
    description: "Read message metadata and draft/send emails after exact-recipient approval.",
    authType: "oauth2",
    scopes: [
      { scope: "https://www.googleapis.com/auth/gmail.readonly", label: "Read email metadata", access: "read" },
      { scope: "https://www.googleapis.com/auth/gmail.send", label: "Send email", access: "write" },
    ],
    apiDomains: ["gmail.googleapis.com", "www.googleapis.com", "oauth2.googleapis.com", "accounts.google.com"],
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    authorizeParams: { access_type: "offline", prompt: "consent" },
  },
  {
    id: "google_drive",
    label: "Google Drive",
    description: "List and read files the owner selects (read-only).",
    authType: "oauth2",
    scopes: [{ scope: "https://www.googleapis.com/auth/drive.readonly", label: "Read Drive files", access: "read" }],
    apiDomains: ["www.googleapis.com", "oauth2.googleapis.com", "accounts.google.com"],
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    authorizeParams: { access_type: "offline", prompt: "consent" },
  },
  {
    id: "github",
    label: "GitHub",
    description: "Read repositories and issues; approved writes can update files, comments and issues.",
    authType: "token",
    scopes: [
      { scope: "repo:read", label: "Read repositories, contents and issues", access: "read" },
      { scope: "repo:write", label: "Update repository files, create comments and issues", access: "write" },
    ],
    apiDomains: ["api.github.com"],
  },
];

export function getConnector(id: string): ConnectorDefinition {
  const c = CONNECTOR_CATALOG.find((x) => x.id === id);
  if (!c) throw new CletusError(ErrorCodes.VALIDATION, `Unknown connector: ${id}`, 404);
  return c;
}

export interface IntegrationEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  GITHUB_TOKEN?: string;
}

export function googleConfigured(env: IntegrationEnv = process.env as IntegrationEnv): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

/** OAuth state is signed so a callback cannot be forged or replayed across workspaces. */
export function createOAuthState(secret: string, data: { workspaceId: string; userId: string; connectorId: string }): string {
  const payload = Buffer.from(JSON.stringify({ ...data, nonce: randomToken(8), at: Date.now() }), "utf8").toString("base64url");
  const sig = sha256Hex(`${payload}.${secret}`);
  return `${payload}.${sig.slice(0, 32)}`;
}

export function verifyOAuthState(secret: string, state: string, maxAgeMs = 15 * 60_000): { workspaceId: string; userId: string; connectorId: string } {
  const [payload, sig] = (state || "").split(".");
  if (!payload || !sig) throw new CletusError(ErrorCodes.VALIDATION, "Invalid OAuth state", 400);
  const expected = sha256Hex(`${payload}.${secret}`).slice(0, 32);
  if (!safeEqual(sig, expected)) throw new CletusError(ErrorCodes.VALIDATION, "OAuth state signature mismatch", 400);
  let parsed: { workspaceId: string; userId: string; connectorId: string; at: number };
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new CletusError(ErrorCodes.VALIDATION, "Invalid OAuth state payload", 400);
  }
  if (Date.now() - parsed.at > maxAgeMs) throw new CletusError(ErrorCodes.VALIDATION, "OAuth state expired", 400);
  return { workspaceId: parsed.workspaceId, userId: parsed.userId, connectorId: parsed.connectorId };
}

export function buildGoogleAuthorizeUrl(
  connectorId: string,
  state: string,
  env: IntegrationEnv = process.env as IntegrationEnv,
): string {
  const def = getConnector(connectorId);
  if (def.authType !== "oauth2" || !def.authUrl) throw new CletusError(ErrorCodes.VALIDATION, `${connectorId} does not use OAuth`, 400);
  if (!googleConfigured(env)) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Google OAuth is not configured (set GOOGLE_CLIENT_ID/SECRET)", 503);
  const redirectUri = env.GOOGLE_REDIRECT_URI || `${process.env.CLETUS_PUBLIC_URL || "http://localhost:3000"}/api/integrations/google_calendar/callback`;
  const url = new URL(def.authUrl);
  url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID!);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", def.scopes.map((s) => s.scope).join(" "));
  url.searchParams.set("state", state);
  for (const [k, v] of Object.entries(def.authorizeParams || {})) url.searchParams.set(k, v);
  return url.toString();
}

export interface TokenBundle {
  accessToken: string;
  refreshToken?: string | null;
  scope?: string;
  tokenType?: string;
  expiresAt?: string | null;
}

export function encryptTokenBundle(bundle: TokenBundle, secret: string): string {
  return encryptSecret(JSON.stringify(bundle), secret);
}

export function decryptTokenBundle(ciphertext: string, secret: string): TokenBundle {
  return JSON.parse(decryptSecret(ciphertext, secret)) as TokenBundle;
}

/** Sanitize an integration record for API responses: no tokens ever leave the server. */
export function sanitizeIntegration(i: Integration): Omit<Integration, "tokenCiphertext"> & { hasToken: boolean } {
  const { tokenCiphertext, ...rest } = i;
  return { ...rest, hasToken: Boolean(tokenCiphertext) };
}

export async function listIntegrations(store: Store, actor: GatewayActor): Promise<Integration[]> {
  if (!can(actor, Permission.INTEGRATIONS_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to manage integrations", 403);
  const all = await store.list<Integration>("integrations", { workspaceId: actor.workspaceId });
  return all.filter((i) => !i.deletedAt);
}

export async function saveIntegration(
  store: Store,
  actor: GatewayActor,
  secret: string,
  input: { connectorId: string; bundle: TokenBundle; accountEmail?: string | null; accountId?: string | null; scopes?: string[] },
): Promise<Integration> {
  if (!can(actor, Permission.INTEGRATIONS_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to manage integrations", 403);
  const def = getConnector(input.connectorId);
  const existing = (await store.list<Integration>("integrations", { workspaceId: actor.workspaceId, provider: def.id }))
    .find((i) => !i.deletedAt);
  const ts = nowIso();
  const ciphertext = encryptTokenBundle(input.bundle, secret);
  const scopes = input.scopes ?? def.scopes.map((s) => s.scope);
  let saved: Integration;
  if (existing) {
    saved = await store.update<Integration>("integrations", existing.id, {
      scopes, status: "connected", tokenCiphertext: ciphertext,
      tokenExpiresAt: input.bundle.expiresAt ?? null, accountEmail: input.accountEmail ?? existing.accountEmail ?? null,
      accountId: input.accountId ?? existing.accountId ?? null, connectedBy: actor.id, lastError: null, revokedAt: null, updatedAt: ts,
    });
  } else {
    saved = await store.insert<Integration>("integrations", {
      id: newId("int"), workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null,
      provider: def.id, accountEmail: input.accountEmail ?? null, accountId: input.accountId ?? null, scopes, status: "connected",
      tokenCiphertext: ciphertext, tokenExpiresAt: input.bundle.expiresAt ?? null, connectedBy: actor.id, lastUsedAt: null, lastError: null, revokedAt: null,
    });
  }
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: "integration.connected", targetType: "integration", targetId: saved.id,
    policyDecision: "allowed", outcome: "success", detail: { provider: def.id, scopes },
  });
  return saved;
}

export async function revokeIntegration(store: Store, actor: GatewayActor, integrationId: string, opts: { fetcher?: typeof fetch; env?: IntegrationEnv } = {}): Promise<Integration> {
  if (!can(actor, Permission.INTEGRATIONS_MANAGE)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to manage integrations", 403);
  const integration = await store.get<Integration>("integrations", integrationId);
  if (!integration || integration.deletedAt || integration.workspaceId !== actor.workspaceId) {
    throw new CletusError(ErrorCodes.NOT_FOUND, "Integration not found", 404);
  }
  // Best-effort upstream revocation for Google tokens; local revocation always happens.
  if (integration.tokenCiphertext && googleConfigured(opts.env)) {
    try {
      const bundle = decryptTokenBundle(integration.tokenCiphertext, process.env.CLETUS_APP_SECRET || "");
      const token = bundle.refreshToken || bundle.accessToken;
      await fetchWithPolicy(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: "POST", allowedDomains: ["oauth2.googleapis.com"], fetcher: opts.fetcher, timeoutMs: 8000, maxPerMinute: 30,
      });
    } catch {
      /* upstream revoke is best-effort */
    }
  }
  const updated = await store.update<Integration>("integrations", integrationId, {
    status: "revoked", tokenCiphertext: null, tokenExpiresAt: null, revokedAt: nowIso(), updatedAt: nowIso(),
  });
  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: "integration.revoked", targetType: "integration", targetId: integrationId,
    policyDecision: "allowed", outcome: "success", detail: { provider: integration.provider },
  });
  return updated;
}

export async function exchangeGoogleCode(
  code: string,
  env: IntegrationEnv = process.env as IntegrationEnv,
  opts: { fetcher?: typeof fetch } = {},
): Promise<TokenBundle> {
  if (!googleConfigured(env)) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Google OAuth is not configured", 503);
  const redirectUri = env.GOOGLE_REDIRECT_URI || `${process.env.CLETUS_PUBLIC_URL || "http://localhost:3000"}/api/integrations/google_calendar/callback`;
  const res = await fetchWithPolicy("https://oauth2.googleapis.com/token", {
    method: "POST", allowedDomains: ["oauth2.googleapis.com"], fetcher: opts.fetcher,
    body: JSON.stringify({
      code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri, grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `Google token exchange failed (${res.status})`, 502);
  const json = JSON.parse(res.body) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; token_type?: string; error?: string };
  if (!json.access_token) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, json.error || "Google did not return an access token", 502);
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    scope: json.scope,
    tokenType: json.token_type || "Bearer",
    expiresAt: json.expires_in ? new Date(Date.now() + json.expires_in * 1000).toISOString() : null,
  };
}

/**
 * Get a usable access token for a connector, refreshing + rotating when near expiry.
 * Returns null when the connector is not connected.
 */
export async function getConnectorAccessToken(
  store: Store,
  workspaceId: string,
  connectorId: string,
  secret: string,
  opts: { fetcher?: typeof fetch; env?: IntegrationEnv; forceRefresh?: boolean } = {},
): Promise<{ token: string; integration: Integration } | null> {
  const integration = (await store.list<Integration>("integrations", { workspaceId, provider: connectorId }))
    .find((i) => !i.deletedAt && i.status === "connected");
  if (!integration || !integration.tokenCiphertext) return null;
  const bundle = decryptTokenBundle(integration.tokenCiphertext, secret);
  const env = opts.env ?? (process.env as IntegrationEnv);

  // Static-token connectors (GitHub PAT)
  if (getConnector(connectorId).authType === "token") {
    return { token: bundle.accessToken, integration };
  }

  const expiresSoon = bundle.expiresAt ? new Date(bundle.expiresAt).getTime() - Date.now() < 60_000 : false;
  if (!opts.forceRefresh && !expiresSoon) return { token: bundle.accessToken, integration };
  if (!bundle.refreshToken) return { token: bundle.accessToken, integration };

  const res = await fetchWithPolicy("https://oauth2.googleapis.com/token", {
    method: "POST", allowedDomains: ["oauth2.googleapis.com"], fetcher: opts.fetcher,
    body: JSON.stringify({
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: bundle.refreshToken, grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    await store.update<Integration>("integrations", integration.id, { status: "error", lastError: `Token refresh failed (${res.status})`, updatedAt: nowIso() });
    throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Could not refresh connector token; reconnect the integration", 502);
  }
  const json = JSON.parse(res.body) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
  if (!json.access_token) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Refresh response missing access token", 502);
  const rotated: TokenBundle = {
    accessToken: json.access_token,
    refreshToken: json.refresh_token || bundle.refreshToken,
    scope: json.scope || bundle.scope,
    tokenType: "Bearer",
    expiresAt: json.expires_in ? new Date(Date.now() + json.expires_in * 1000).toISOString() : bundle.expiresAt ?? null,
  };
  await store.update<Integration>("integrations", integration.id, {
    tokenCiphertext: encryptTokenBundle(rotated, secret), tokenExpiresAt: rotated.expiresAt ?? null, lastError: null, updatedAt: nowIso(),
  });
  const updated = (await store.get<Integration>("integrations", integration.id))!;
  return { token: rotated.accessToken, integration: updated };
}

/** Connector API call through the outbound gateway (domain allowlist = connector API domains). */
export async function connectorRequest(
  connectorId: string,
  url: string,
  token: string,
  opts: FetchPolicyOptions & { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" } = {},
): Promise<{ ok: boolean; status: number; json: unknown; body: string }> {
  const def = getConnector(connectorId);
  const res = await fetchWithPolicy(url, {
    ...opts,
    allowedDomains: def.apiDomains,
    headers: { ...(opts.headers || {}), authorization: `Bearer ${token}` },
  });
  let json: unknown = null;
  try {
    json = res.body ? JSON.parse(res.body) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json, body: res.body };
}
