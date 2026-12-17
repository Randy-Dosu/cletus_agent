"use client";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useState } from "react";

interface Scope { scope: string; label: string; access: string }
interface CatalogEntry { id: string; label: string; description: string; authType: string; scopes: Scope[]; configured: boolean }
interface IntegrationRow {
  id: string; provider: string; accountEmail?: string | null; accountId?: string | null; scopes: string[];
  status: string; tokenExpiresAt?: string | null; lastUsedAt?: string | null; lastError?: string | null; connectedAt?: string; createdAt: string;
}

export default function IntegrationsPage() {
  const { lang } = usePrefs();
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationRow[]>([]);
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/integrations");
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setCatalog(data.catalog || []);
      setIntegrations(data.integrations || []);
    } else {
      setError(data?.error?.message || pageLabel("Could not load integrations", lang));
    }
  }, []);

  useEffect(() => {
    load();
    const params = new URLSearchParams(window.location.search);
    if (params.get("connected")) setNotice(`Connected ${params.get("connected")}.`);
    if (params.get("error")) setError(`Connection failed: ${params.get("error")}`);
  }, [load]);

  async function startOAuth(connectorId: string) {
    setBusy(connectorId);
    setError(null);
    const res = await fetch("/api/integrations", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ connectorId, startOAuth: true }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setError(data?.error?.message || pageLabel("Could not start OAuth", lang)); return; }
    window.location.href = data.authorizeUrl;
  }

  async function connectToken(connectorId: string) {
    setBusy(connectorId);
    setError(null);
    const res = await fetch("/api/integrations", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ connectorId, token: tokens[connectorId] || "", account: "github" }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setError(data?.error?.message || pageLabel("Could not connect", lang)); return; }
    setNotice(pageLabel("Connected. The token is encrypted at rest and never shown again.", lang));
    setTokens({ ...tokens, [connectorId]: "" });
    load();
  }

  async function revoke(id: string) {
    if (!confirm(pageLabel("Revoke this integration? Stored tokens will be deleted and future actions will fail until reconnected.", lang))) return;
    const res = await fetch("/api/integrations", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    if (res.ok) { setNotice(pageLabel("Integration revoked.", lang)); load(); }
  }

  const active = (id: string) => integrations.find((i) => i.provider === id && i.status === "connected");

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Integrations", lang)}</div>
          <h1 className="page-title">{pageLabel("Connected apps", lang)}</h1>
          <div className="page-sub">{pageLabel("Connect approved services with narrow scopes. Tokens are encrypted at rest and never leave the server. Every external write (email, calendar event, GitHub issue) requires your explicit approval of the exact destination and content.", lang)}</div>
        </div>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="banner banner-ok" style={{ marginBottom: 12 }}>{notice}</div>}

      {catalog.map((c) => {
        const conn = active(c.id);
        return (
          <div key={c.id} className="card">
            <div className="row between">
              <div>
                <h3 className="mb-0">{c.label} {conn && <span className="badge badge-ok">{pageLabel("connected", lang)}</span>}</h3>
                <div className="small muted">{c.description}</div>
              </div>
              <div>
                {conn ? (
                  <button className="btn btn-sm btn-danger" onClick={() => revoke(conn.id)}>{pageLabel("Revoke", lang)}</button>
                ) : c.authType === "oauth2" ? (
                  <button className="btn btn-sm btn-primary" disabled={busy === c.id || !c.configured} onClick={() => startOAuth(c.id)}>
                    {c.configured ? pageLabel("Connect with Google", lang) : pageLabel("Google OAuth not configured", lang)}
                  </button>
                ) : (
                  <span className="small muted">{pageLabel("Use a fine-grained token below", lang)}</span>
                )}
              </div>
            </div>

            <div className="row small mt-1" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="muted">{pageLabel("Scopes:", lang)}</span>
              {c.scopes.map((s) => (
                <span key={s.scope} className={`badge ${s.access === "write" ? "badge-warn" : ""}`} title={s.scope}>{s.label} ({s.access})</span>
              ))}
            </div>

            {conn && (
              <div className="small muted mt-1">
                {pageLabel("Connected", lang)}{conn.accountEmail ? ` as ${conn.accountEmail}` : ""}{conn.accountId ? ` (${conn.accountId})` : ""}.
                {conn.lastUsedAt ? ` Last used ${new Date(conn.lastUsedAt).toLocaleString()}.` : " Not used yet."}
              </div>
            )}
            {conn?.lastError && <div className="small" style={{ color: "var(--danger)" }}>{conn.lastError}</div>}

            {!conn && c.authType === "token" && (
              <div className="row mt-1">
                <input
                  type="password"
                  placeholder="GitHub connection credential (repository contents access)"
                  value={tokens[c.id] || ""}
                  onChange={(e) => setTokens({ ...tokens, [c.id]: e.target.value })}
                />
                <button className="btn btn-sm btn-primary" disabled={busy === c.id || !(tokens[c.id] || "").trim()} onClick={() => connectToken(c.id)}>{pageLabel("Connect token", lang)}</button>
              </div>
            )}
          </div>
        );
      })}

      <div className="card">
        <h3>{pageLabel("Rules", lang)}</h3>
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
          <li>{pageLabel("External writes (send email, create event, post issue/comment) are created as approvals bound to the exact payload hash; nothing is sent until you approve and execute.", lang)}</li>
          <li>{pageLabel("Connector API calls go through the outbound gateway: only the connector&apos;s API domains are reachable, redirects are not followed on writes, responses are size- and time-limited.", lang)}</li>
          <li>{pageLabel("Tokens are stored encrypted with", lang)}{" "}<code>CLETUS_APP_SECRET</code> {pageLabel("and are never returned by the API, logged or placed in prompts.", lang)}</li>
          <li>{pageLabel("Revoking an integration deletes the stored tokens; refresh tokens rotate when the provider issues new ones.", lang)}</li>
          <li>{pageLabel("WhatsApp Business Platform and Instagram require provider-side business approvals; personal-account automation is intentionally not offered.", lang)}</li>
        </ul>
      </div>
    </div>
  );
}
