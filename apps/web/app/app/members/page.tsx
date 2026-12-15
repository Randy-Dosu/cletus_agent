"use client";
import "./members.css";
import { pageLabel } from "@/lib/page-labels";
import { uiLabel } from "@/lib/ui-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useState } from "react";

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

export default function MembersPage() {
  const { lang, t } = usePrefs();
  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [canInvite, setCanInvite] = useState(false);
  const [email, setEmail] = useState("");
  const [permissions, setPermissions] = useState<string[]>(["chat.use", "tasks.read", "tasks.write", "projects.read", "projects.write", "files.read", "files.write"]);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/members");
    const data = await res.json();
    if (res.ok) {
      setMembers(data.members);
      setCanInvite(data.canInvite);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInviteLink(null);
    const res = await fetch("/api/members", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, permissions }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || pageLabel("Invitation failed", lang));
      return;
    }
    setInviteLink(data.inviteLink);
    setEmail("");
    load();
  }

  async function setStatus(id: string, status: string) {
    await fetch(`/api/members/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    load();
  }

  async function togglePermission(m: MemberRow, perm: string) {
    const next = m.permissions.includes(perm) ? m.permissions.filter((p) => p !== perm) : [...m.permissions, perm];
    await fetch(`/api/members/${m.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ permissions: next }),
    });
    load();
  }

  return (
    <div className="page members-page">
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Members", lang)}</div>
          <h1 className="page-title">{pageLabel("Trusted users", lang)}</h1>
          <p className="page-sub">{pageLabel("Up to 5 trusted users. Private data stays private by default; share projects explicitly.", lang)}</p>
        </div>
      </div>

      <section className="card members-section" aria-labelledby="members-list-title">
        <h2 id="members-list-title">{pageLabel("Members", lang)}</h2>
        {!members ? <p className="muted">{pageLabel("Loading…", lang)}</p> : members.length === 0 ? <p className="muted">{t("members.empty")}</p> : (
          <div className="members-list">
            {members.map((m) => (
              <article className="members-item" key={m.id}>
                <div className="members-item-head">
                  <div className="members-identity">
                    <strong>{m.displayName || "—"}</strong>
                    {m.email && <span className="muted small">{m.email}</span>}
                  </div>
                  <div className="members-badges">
                    <span className="badge">{uiLabel(m.role, lang)}</span>
                    <span className={`badge ${m.status === "active" ? "badge-ok" : m.status === "revoked" ? "badge-danger" : "badge-warn"}`}>{uiLabel(m.status, lang)}</span>
                  </div>
                </div>
                {m.role === "owner" ? (
                  <p className="members-owner-note">{pageLabel("All permissions (owner)", lang)}</p>
                ) : (
                  <>
                    {canInvite && (
                      <div className="members-item-actions">
                        {m.status !== "active" ? (
                          <button type="button" className="btn btn-sm btn-ok" onClick={() => setStatus(m.id, "active")}>{pageLabel("Reactivate", lang)}</button>
                        ) : (
                          <>
                            <button type="button" className="btn btn-sm" onClick={() => setStatus(m.id, "suspended")}>{pageLabel("Suspend", lang)}</button>
                            <button type="button" className="btn btn-sm btn-soft-danger" onClick={() => setStatus(m.id, "revoked")}>{pageLabel("Revoke", lang)}</button>
                          </>
                        )}
                      </div>
                    )}
                    <details className="members-permissions">
                      <summary>{pageLabel("Permissions", lang)} <span className="members-permission-count">{m.permissions.length}</span></summary>
                      <div className="members-permission-grid">
                        {ALL_PERMISSIONS.map((p) => (
                          <button
                            key={p}
                            type="button"
                            className={`btn btn-sm ${m.permissions.includes(p) ? "btn-primary" : ""}`}
                            aria-pressed={m.permissions.includes(p)}
                            disabled={!canInvite}
                            onClick={() => togglePermission(m, p)}
                          >
                            {uiLabel(p, lang)}
                          </button>
                        ))}
                      </div>
                    </details>
                  </>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {canInvite && (
        <section className="card members-section members-invite" aria-labelledby="members-invite-title">
          <h2 id="members-invite-title">{pageLabel("Invite a trusted user", lang)}</h2>
          <form onSubmit={invite}>
            <div className="field members-email-field">
              <label htmlFor="invite-email">{pageLabel("Email", lang)}</label>
              <input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <fieldset className="members-fieldset">
              <legend>{pageLabel("Permissions", lang)}</legend>
              <div className="members-permission-grid">
                {ALL_PERMISSIONS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`btn btn-sm ${permissions.includes(p) ? "btn-primary" : ""}`}
                    aria-pressed={permissions.includes(p)}
                    onClick={() => setPermissions(permissions.includes(p) ? permissions.filter((x) => x !== p) : [...permissions, p])}
                  >
                    {uiLabel(p, lang)}
                  </button>
                ))}
              </div>
            </fieldset>
            {error && <div className="banner banner-danger members-feedback" role="alert">{error}</div>}
            {inviteLink && (
              <div className="banner banner-ok members-feedback" role="status">
                {pageLabel("Invitation created. Share this one-time link:", lang)} <code>{inviteLink}</code>
              </div>
            )}
            <button className="btn btn-primary members-invite-submit">{pageLabel("Create invitation", lang)}</button>
          </form>
        </section>
      )}
    </div>
  );
}
