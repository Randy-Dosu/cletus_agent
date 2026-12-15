"use client";
import { uiLabel } from "@/lib/ui-labels";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePrefs } from "@/components/Prefs";

interface MemberRow {
  id: string;
  email: string | null;
  displayName: string | null;
  role: string;
  status: string;
  permissions: string[];
}

const ALL_PERMISSIONS = [
  "chat.use",
  "tasks.read",
  "tasks.write",
  "projects.read",
  "projects.write",
  "files.read",
  "files.write",
  "memory.read",
  "memory.write",
  "calendar.read",
  "calendar.write",
  "research.run",
  "voice.use",
];

export function MembersTab() {
  const { t, lang } = usePrefs();
  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [canInvite, setCanInvite] = useState(false);
  const [email, setEmail] = useState("");
  const [permissions, setPermissions] = useState<string[]>(["chat.use", "tasks.read", "tasks.write", "projects.read", "projects.write", "files.read", "files.write"]);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/members");
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setMembers(data.members || []);
      setCanInvite(Boolean(data.canInvite));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInviteLink(null);
    const res = await fetch("/api/members", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, permissions }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Invitation failed");
      return;
    }
    setInviteLink(data.inviteLink);
    setEmail("");
    load();
  }

  async function setStatus(id: string, status: string) {
    await fetch(`/api/members/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) });
    load();
  }

  async function togglePermission(m: MemberRow, perm: string) {
    const next = m.permissions.includes(perm) ? m.permissions.filter((p) => p !== perm) : [...m.permissions, perm];
    await fetch(`/api/members/${m.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ permissions: next }) });
    load();
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      <p className="tiny muted" style={{ margin: 0 }}>{t("settings.membersBeta")}</p>

      {!members ? (
        <p className="muted">{t("common.loading")}</p>
      ) : (
        <section className="card">
          <div className="row between" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>{lang === "es" ? "Usuarios de confianza" : "Trusted users"}</h3>
            <span className="badge">{members.length} / 5</span>
          </div>
          <div>
            {members.map((m) => (
              <div key={m.id} className="member-row">
                <div className="member-main">
                  <strong>{m.displayName || "—"}</strong>
                  <div className="tiny muted">{m.email}</div>
                  {m.role !== "owner" && (
                    <div className="row" style={{ gap: 4, marginTop: 6, flexWrap: "wrap" }}>
                      {ALL_PERMISSIONS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          className={`pill pill-xs${m.permissions.includes(p) ? " active" : ""}`}
                          disabled={!canInvite}
                          aria-pressed={m.permissions.includes(p)}
                          onClick={() => togglePermission(m, p)}
                        >
                          {uiLabel(p, lang)}
                        </button>
                      ))}
                    </div>
                  )}
                  {m.role === "owner" && <div className="tiny muted" style={{ marginTop: 4 }}>{lang === "es" ? "Todos los permisos (propietario)" : "All permissions (owner)"}</div>}
                </div>
                <div className="member-actions">
                  <span className={`badge ${m.status === "active" ? "badge-ok" : m.status === "revoked" ? "badge-danger" : "badge-warn"}`}>{uiLabel(m.status, lang)}</span>
                  <span className="badge">{uiLabel(m.role, lang)}</span>
                  {m.role !== "owner" && canInvite && (
                    m.status !== "active" ? (
                      <button type="button" className="btn btn-sm btn-ok" onClick={() => setStatus(m.id, "active")}>{lang === "es" ? "Reactivar" : "Reactivate"}</button>
                    ) : (
                      <>
                        <button type="button" className="btn btn-sm" onClick={() => setStatus(m.id, "suspended")}>{lang === "es" ? "Suspender" : "Suspend"}</button>
                        <button type="button" className="btn btn-sm btn-danger" onClick={() => setStatus(m.id, "revoked")}>{lang === "es" ? "Revocar" : "Revoke"}</button>
                      </>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {canInvite && (
        <section className="card">
          <h3>{lang === "es" ? "Invitar a un usuario de confianza" : "Invite a trusted user"}</h3>
          <form onSubmit={invite}>
            <div className="field">
              <label htmlFor="invite-email">{t("auth.email")}</label>
              <input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label>{lang === "es" ? "Permisos" : "Permissions"}</label>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {ALL_PERMISSIONS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`pill pill-xs${permissions.includes(p) ? " active" : ""}`}
                    aria-pressed={permissions.includes(p)}
                    onClick={() => setPermissions(permissions.includes(p) ? permissions.filter((x) => x !== p) : [...permissions, p])}
                  >
                    {uiLabel(p, lang)}
                  </button>
                ))}
              </div>
            </div>
            {error && <div className="banner banner-danger" style={{ marginBottom: 10 }}>{error}</div>}
            {inviteLink && (
              <div className="banner banner-ok" style={{ marginBottom: 10, wordBreak: "break-all" }}>
                {lang === "es" ? "Invitación creada. Comparte este enlace de un solo uso: " : "Invitation created. Share this one-time link: "}
                <code>{inviteLink}</code>
              </div>
            )}
            <button className="btn btn-primary" disabled={busy}>{busy ? t("common.working") : lang === "es" ? "Crear invitación" : "Create invitation"}</button>
          </form>
        </section>
      )}
      <p className="tiny muted" style={{ marginBottom: 0 }}>
        <Link href="/app/members">{lang === "es" ? "Abrir la página completa de miembros" : "Open the full Members page"}</Link>
      </p>
    </div>
  );
}
