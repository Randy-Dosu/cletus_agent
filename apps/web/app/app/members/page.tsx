"use client";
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
      setError(data?.error?.message || "Invitation failed");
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
          <div className="phase">Members</div>
          <h1 className="page-title">Trusted users</h1>
          <div className="page-sub">Up to 5 trusted users. Private data stays private by default; share projects explicitly.</div>
        </div>
      </div>

      <div className="card">
        <h3>Members</h3>
        {!members ? (
          <p className="muted">Loading…</p>
        ) : (
          <table>
            <thead>
              <tr><th>User</th><th>Role</th><th>Status</th><th>Permissions</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.displayName || "—"}</strong>
                    <div className="tiny muted">{m.email}</div>
                  </td>
                  <td><span className="badge">{m.role.replace("_", " ")}</span></td>
                  <td>
                    <span className={`badge ${m.status === "active" ? "badge-ok" : m.status === "revoked" ? "badge-danger" : "badge-warn"}`}>{m.status}</span>
                  </td>
                  <td>
                    {m.role === "owner" ? (
                      <span className="tiny muted">All permissions (owner)</span>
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
                            {p}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    {m.role !== "owner" && canInvite && (
                      <div className="row" style={{ gap: 6 }}>
                        {m.status !== "active" ? (
                          <button className="btn btn-sm btn-ok" onClick={() => setStatus(m.id, "active")}>Reactivate</button>
                        ) : (
                          <>
                            <button className="btn btn-sm" onClick={() => setStatus(m.id, "suspended")}>Suspend</button>
                            <button className="btn btn-sm btn-danger" onClick={() => setStatus(m.id, "revoked")}>Revoke</button>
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
          <h3>Invite a trusted user</h3>
          <form onSubmit={invite}>
            <div className="field">
              <label htmlFor="invite-email">Email</label>
              <input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label>Permissions</label>
              <div className="row" style={{ gap: 6 }}>
                {ALL_PERMISSIONS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`btn btn-sm ${permissions.includes(p) ? "btn-primary" : ""}`}
                    onClick={() => setPermissions(permissions.includes(p) ? permissions.filter((x) => x !== p) : [...permissions, p])}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            {error && <div className="banner banner-danger" style={{ marginBottom: 10 }}>{error}</div>}
            {inviteLink && (
              <div className="banner banner-ok" style={{ marginBottom: 10 }}>
                Invitation created. Share this one-time link: <code>{inviteLink}</code>
              </div>
            )}
            <button className="btn btn-primary">Create invitation</button>
          </form>
        </div>
      )}
    </div>
  );
}
