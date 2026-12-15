"use client";
import { useCallback, useEffect, useState } from "react";

interface DeviceRow {
  id: string;
  name: string;
  platform: string;
  status: string;
  agentVersion: string;
  lastSeenAt: string | null;
  approvedRoots: string[];
  allowlistedApps: string[];
}

export default function DevicesPage() {
  const [devices, setDevices] = useState<DeviceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("windows");
  const [credential, setCredential] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<{ device: DeviceRow; commands: Array<{ id: string; type: string; status: string; createdAt: string; result?: { summary?: string } | null; error?: string | null }> } | null>(null);
  const [cmdType, setCmdType] = useState("file.list");
  const [cmdPath, setCmdPath] = useState("");
  const [cmdApp, setCmdApp] = useState("notepad.exe");

  const load = useCallback(async () => {
    const res = await fetch("/api/devices");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setDevices(data.devices);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setCredential(null);
    const res = await fetch("/api/devices/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, platform }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Registration failed");
      return;
    }
    setCredential(data.credential);
    setNotice(`Device "${data.device.name}" registered. Set CLETUS_DEVICE_TOKEN on the device and run "npm run agent". Credential expires in 60 minutes and rotates automatically.`);
    setName("");
    load();
  }

  async function setStatus(id: string, status: string) {
    await fetch(`/api/devices/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) });
    load();
    if (selected?.device.id === id) openDevice(id);
  }

  async function openDevice(id: string) {
    const res = await fetch(`/api/devices/${id}`);
    const data = await res.json().catch(() => ({}));
    if (res.ok) setSelected({ device: data.device, commands: data.commands });
  }

  async function sendCommand(deviceId: string) {
    setError(null);
    setNotice(null);
    const args = cmdType === "app.launch" ? { app: cmdApp } : cmdType === "dev.status" ? {} : { path: cmdPath };
    const res = await fetch(`/api/devices/${deviceId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: cmdType, args }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Command rejected");
      return;
    }
    setNotice(`Command ${cmdType} queued for delivery (${data.command.status}). Expires ${new Date(data.command.expiresAt).toLocaleTimeString()}.`);
    openDevice(deviceId);
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">Devices</div>
          <h1 className="page-title">Local agent devices</h1>
          <div className="page-sub">Outbound-connected agents only. Standard user, allowlisted roots, no arbitrary shell. Pause or revoke instantly.</div>
        </div>
        <button className="btn btn-sm" onClick={load}>Refresh</button>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="banner banner-ok" style={{ marginBottom: 12 }}>{notice}</div>}
      {credential && (
        <div className="banner banner-warn" style={{ marginBottom: 12 }}>
          <strong>Device credential (shown once):</strong> <code style={{ wordBreak: "break-all" }}>{credential}</code>
          <div className="tiny mt-1">Store it only on the device, e.g. <code>CLETUS_DEVICE_TOKEN=… CLETUS_API_URL=http://localhost:3000 npm run agent</code></div>
        </div>
      )}

      <div className="card">
        <h3>Register a device</h3>
        <form onSubmit={register} className="row">
          <div className="field grow"><label htmlFor="d-name">Device name</label><input id="d-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Randy's Windows PC" required /></div>
          <div className="field" style={{ width: 160 }}><label htmlFor="d-plat">Platform</label>
            <select id="d-plat" value={platform} onChange={(e) => setPlatform(e.target.value)}>
              <option value="windows">Windows</option><option value="macos">macOS</option><option value="linux">Linux</option>
            </select>
          </div>
          <button className="btn btn-primary" disabled={busy}>Register</button>
        </form>
      </div>

      <div className="card">
        <h3>Devices</h3>
        {!devices ? <p className="muted">Loading…</p> : devices.length === 0 ? <p className="muted small">No devices registered.</p> : (
          <table>
            <thead><tr><th>Device</th><th>Status</th><th>Last seen</th><th>Approved roots</th><th></th></tr></thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.name}</strong><div className="tiny muted">{d.platform} · agent {d.agentVersion}</div></td>
                  <td><span className={`badge ${d.status === "active" ? "badge-ok" : d.status === "revoked" ? "badge-danger" : "badge-warn"}`}>{d.status}</span></td>
                  <td className="tiny">{d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : "never"}</td>
                  <td className="tiny mono">{d.approvedRoots.join(", ")}</td>
                  <td className="right nowrap">
                    <button className="btn btn-sm" onClick={() => openDevice(d.id)}>Manage</button>{" "}
                    {d.status === "active" ? (
                      <>
                        <button className="btn btn-sm" onClick={() => setStatus(d.id, "paused")}>Pause</button>{" "}
                        <button className="btn btn-sm btn-danger" onClick={() => setStatus(d.id, "revoked")}>Revoke</button>
                      </>
                    ) : (
                      <button className="btn btn-sm btn-ok" onClick={() => setStatus(d.id, "active")}>Activate</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <div className="card">
          <div className="row between">
            <h3 className="mb-0">{selected.device.name}</h3>
            <button className="btn btn-sm" onClick={() => setSelected(null)}>Close</button>
          </div>
          <p className="tiny muted">Roots: <span className="mono">{selected.device.approvedRoots.join(", ")}</span> · Apps: {selected.device.allowlistedApps.join(", ")}</p>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div className="field" style={{ width: 160 }}><label htmlFor="c-type">Command</label>
              <select id="c-type" value={cmdType} onChange={(e) => setCmdType(e.target.value)}>
                <option value="file.list">List files</option>
                <option value="file.read">Read file</option>
                <option value="file.create">Create file</option>
                <option value="file.write">Write file</option>
                <option value="app.launch">Launch app</option>
                <option value="dev.status">Device status</option>
              </select>
            </div>
            {cmdType === "app.launch" ? (
              <div className="field grow"><label htmlFor="c-app">App (allowlisted)</label>
                <select id="c-app" value={cmdApp} onChange={(e) => setCmdApp(e.target.value)}>
                  {selected.device.allowlistedApps.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </div>
            ) : cmdType === "dev.status" ? null : (
              <div className="field grow"><label htmlFor="c-path">Path inside approved root</label>
                <input id="c-path" value={cmdPath} onChange={(e) => setCmdPath(e.target.value)} placeholder={selected.device.approvedRoots[0] + "/notes.txt"} /></div>
            )}
            <button className="btn btn-primary" onClick={() => sendCommand(selected.device.id)}>Queue command</button>
          </div>
          <p className="tiny muted mt-1">Write/create/write commands execute on the device only if the signed command is valid and unexpired (5 minutes). Arbitrary shell is unavailable.</p>

          <h4 className="mt-2">Recent commands</h4>
          {selected.commands.length === 0 ? <p className="muted small">No commands yet.</p> : (
            <table>
              <thead><tr><th>Type</th><th>Status</th><th>Queued</th><th>Result</th></tr></thead>
              <tbody>
                {selected.commands.map((c) => (
                  <tr key={c.id}>
                    <td className="mono tiny">{c.type}</td>
                    <td><span className={`badge ${c.status === "completed" ? "badge-ok" : c.status === "failed" ? "badge-danger" : "badge-warn"}`}>{c.status}</span></td>
                    <td className="tiny">{new Date(c.createdAt).toLocaleString()}</td>
                    <td className="tiny">{c.error || c.result?.summary || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
