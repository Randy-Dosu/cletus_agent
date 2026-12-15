"use client";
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
  const { lang } = usePrefs();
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
    <div>
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Members", lang)}</div>
          <h1 className="page-title">{pageLabel("Trusted users", lang)}</h1>
          <div className="page-sub">{pageLabel("Up to 5 trusted users. Private data stays private by default; share projects explicitly.", lang)}</div>
        </div>
      </div>

      <div className="card">
        <h3>{pageLabel("Members", lang)}</h3>
        {!members ? (
          <p className="muted">{pageLabel("Loading…", lang)}</p>
        ) : (
          <table>
            <thead>
              <tr><th>{pageLabel("User", lang)}</th><th>{pageLabel("Role", lang)}</th><th>{pageLabel("Status", lang)}</th><th>{pageLabel("Permissions", lang)}</th><th>{pageLabel("Actions", lang)}</th></tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.displayName || "—"}</strong>
                    <div className="tiny muted">{m.email}</div>
                  </td>
                  <td><span className="badge">{uiLabel(m.role, lang)}</span></td>
                  <td>
                    <span className={`badge ${m.status === "active" ? "badge-ok" : m.status === "revoked" ? "badge-danger" : "badge-warn"}`}>{uiLabel(m.status, lang)}</span>
                  </td>
                  <td>
                    {m.role === "owner" ? (
                      <span className="tiny muted">{pageLabel("All permissions (owner)", lang)}</span>
                    ) : (
                      <div className="row" style={{ gap: 4 }}>
                        {ALL_PERMISSIONS.map((p) => (
                          <button
                            key={p}
                            type="button"
                            className={`btn btn-sm ${m.permissions.includes(p) ? "btn-primary" : ""}`}
                            disabled={!canInvite}
                            onClick={() => togglePermission(m, p)}
                          >
                            {uiLabel(p, lang)}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    {m.role !== "owner" && canInvite && (
                      <div className="row" style={{ gap: 6 }}>
                        {m.status !== "active" ? (
                          <button className="btn btn-sm btn-ok" onClick={() => setStatus(m.id, "active")}>{pageLabel("Reactivate", lang)}</button>
                        ) : (
                          <>
                            <button className="btn btn-sm" onClick={() => setStatus(m.id, "suspended")}>{pageLabel("Suspend", lang)}</button>
                            <button className="btn btn-sm btn-danger" onClick={() => setStatus(m.id, "revoked")}>{pageLabel("Revoke", lang)}</button>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {canInvite && (
        <div className="card">
          <h3>{pageLabel("Invite a trusted user", lang)}</h3>
          <form onSubmit={invite}>
            <div className="field">
              <label htmlFor="invite-email">{pageLabel("Email", lang)}</label>
              <input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label>{pageLabel("Permissions", lang)}</label>
              <div className="row" style={{ gap: 6 }}>
                {ALL_PERMISSIONS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`btn btn-sm ${permissions.includes(p) ? "btn-primary" : ""}`}
                    onClick={() => setPermissions(permissions.includes(p) ? permissions.filter((x) => x !== p) : [...permissions, p])}
                  >
                    {uiLabel(p, lang)}
                  </button>
                ))}
              </div>
            </div>
            {error && <div className="banner banner-danger" style={{ marginBottom: 10 }}>{error}</div>}
            {inviteLink && (
              <div className="banner banner-ok" style={{ marginBottom: 10 }}>
                {pageLabel("Invitation created. Share this one-time link:", lang)}{" "}<code>{inviteLink}</code>
              </div>
            )}
            <button className="btn btn-primary">{pageLabel("Create invitation", lang)}</button>
          </form>
        </div>
      )}
    </div>
  );
}
