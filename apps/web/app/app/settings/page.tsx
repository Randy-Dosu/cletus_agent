"use client";
import { PolicySimulator } from "./policy-sim";
import { OwnerControls } from "./owner-controls";
import { OpsPanel } from "./ops-panel";
import { useCallback, useEffect, useState } from "react";

interface Me {
  user: { id: string; email: string; displayName: string; language: string; timezone: string; role: string; mfaEnabled: boolean };
  workspace: { id: string; name: string; settings: { monthlyBudgetUsd: number; language: string } } | null;
}

export default function SettingsPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ displayName: "", language: "en", timezone: "UTC" });
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/me");
    const data = await res.json();
    setMe(data);
    setForm({ displayName: data.user.displayName, language: data.user.language, timezone: data.user.timezone });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setError(null);
    const res = await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Save failed");
      return;
    }
    setMsg("Profile updated.");
    load();
  }

  async function startMfa() {
    setError(null);
    const res = await fetch("/api/auth/mfa/setup");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Could not start MFA setup");
      return;
    }
    setMfaSetup(data);
  }

  async function confirmMfa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/auth/mfa/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: mfaCode }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Verification failed");
      return;
    }
    setRecoveryCodes(data.recoveryCodes);
    setMfaSetup(null);
    setMfaCode("");
    load();
  }

  async function disableMfa() {
    const code = prompt("Enter a current authenticator or recovery code to disable MFA:");
    if (!code) return;
    const res = await fetch("/api/auth/mfa/setup", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Could not disable MFA");
      return;
    }
    setMsg("MFA disabled.");
    load();
  }

  if (!me) return <p className="muted">Loading…</p>;

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">Settings</div>
          <h1 className="page-title">Account & workspace</h1>
          <div className="page-sub">Profile, language, MFA, budget and data controls.</div>
        </div>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {msg && <div className="banner banner-ok" style={{ marginBottom: 12 }}>{msg}</div>}

      <div className="card">
        <h3>Profile</h3>
        <form onSubmit={saveProfile}>
          <div className="row">
            <div className="field grow"><label htmlFor="dn">Display name</label><input id="dn" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></div>
            <div className="field grow"><label htmlFor="lang">Language</label>
              <select id="lang" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                <option value="en">English</option><option value="es">Español</option>
              </select>
            </div>
            <div className="field grow"><label htmlFor="tz">Timezone</label><input id="tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} /></div>
          </div>
          <button className="btn btn-primary">Save profile</button>
        </form>
      </div>

      <div className="card">
        <h3>Two-factor authentication</h3>
        {me.user.mfaEnabled ? (
          <>
            <p className="small"><span className="badge badge-ok">enabled</span> Your account is protected with TOTP.</p>
            <button className="btn btn-danger btn-sm" onClick={disableMfa}>Disable MFA</button>
          </>
        ) : (
          <>
            <p className="small muted">Add a TOTP authenticator (Google Authenticator, 1Password, etc.). Required before production use.</p>
            {!mfaSetup ? (
              <button className="btn btn-primary" onClick={startMfa}>Set up MFA</button>
            ) : (
              <div>
                <div className="banner banner-info" style={{ marginBottom: 10 }}>
                  <div className="small"><strong>Secret:</strong> <code>{mfaSetup.secret}</code></div>
                  <div className="tiny" style={{ wordBreak: "break-all" }}>{mfaSetup.otpauthUri}</div>
                </div>
                <form onSubmit={confirmMfa} className="row">
                  <input className="inline-input" placeholder="6-digit code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} required />
                  <button className="btn btn-primary">Confirm MFA</button>
                </form>
              </div>
            )}
            {recoveryCodes && (
              <div className="banner banner-warn mt-2">
                <strong>Save these recovery codes now (shown once):</strong>
                <div className="mono small mt-1">{recoveryCodes.join("  ")}</div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="card">
        <h3>Workspace</h3>
        <p className="small">
          Workspace: <strong>{me.workspace?.name}</strong> · Monthly LLM budget ceiling: <strong>${me.workspace?.settings.monthlyBudgetUsd}</strong>
          <span className="muted"> (warn at 70%, hard stop at 100%)</span>
        </p>
        {me.user.role === "owner" ? (
          <OwnerBudgetForm current={me.workspace?.settings.monthlyBudgetUsd ?? 10} onSaved={() => { setMsg("Budget updated."); load(); }} />
        ) : (
          <p className="tiny muted">Only the owner can change workspace policy.</p>
        )}
      </div>

      <div className="card">
        <h3>Data controls</h3>
        <p className="small muted">
          Export and delete conversations, files, memory and voice assets from their pages. Signing out revokes this session;
          the owner can revoke all sessions by suspending and reactivating a member.
        </p>
      </div>
      {me.user.role === "owner" && <OwnerControls />}
      {me.user.role === "owner" && <OpsPanel />}
      <PolicySimulator />
    </div>
  );
}

function OwnerBudgetForm({ current, onSaved }: { current: number; onSaved: () => void }) {
  const [budget, setBudget] = useState(String(current));
  const [error, setError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/workspace", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ monthlyBudgetUsd: Number(budget) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Update failed");
      return;
    }
    onSaved();
  }
  return (
    <form onSubmit={save} className="row">
      <input className="inline-input" type="number" min={0} step={1} value={budget} onChange={(e) => setBudget(e.target.value)} style={{ width: 120 }} />
      <button className="btn">Update budget</button>
      {error && <span className="badge badge-danger">{error}</span>}
    </form>
  );
}
