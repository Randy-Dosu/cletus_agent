"use client";
import "./devices.css";
import { pageLabel } from "@/lib/page-labels";
import { uiLabel } from "@/lib/ui-labels";
import { usePrefs } from "@/components/Prefs";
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
  const { lang } = usePrefs();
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
      setError(data?.error?.message || pageLabel("Registration failed", lang));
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
      setError(data?.error?.message || pageLabel("Command rejected", lang));
      return;
    }
    setNotice(`Command ${cmdType} queued for delivery (${uiLabel(data.command.status, lang)}). Expires ${new Date(data.command.expiresAt).toLocaleTimeString()}.`);
    openDevice(deviceId);
  }

  return (
    <div className="page devices-page">
      <div className="page-head">
        <div className="devices-head-copy">
          <div className="phase">{pageLabel("Devices", lang)}</div>
          <h1 className="page-title">{pageLabel("Local agent devices", lang)}</h1>
          <div className="page-sub">{pageLabel("Outbound-connected agents only. Standard user, allowlisted roots, no arbitrary shell. Pause or revoke instantly.", lang)}</div>
        </div>
        <button className="btn btn-sm" onClick={load}>{pageLabel("Refresh", lang)}</button>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="banner banner-ok" style={{ marginBottom: 12 }}>{notice}</div>}
      {credential && (
        <div className="banner banner-warn" style={{ marginBottom: 12 }}>
          <strong>{pageLabel("Device credential (shown once):", lang)}</strong> <code style={{ wordBreak: "break-all" }}>{credential}</code>
          <div className="tiny mt-1">{pageLabel("Store it only on the device, e.g.", lang)}{" "}<code>CLETUS_DEVICE_TOKEN=… CLETUS_API_URL=http://localhost:3000 npm run agent</code></div>
        </div>
      )}

      <div className="card">
        <h3>{pageLabel("Register a device", lang)}</h3>
        <form onSubmit={register} className="devices-register-form">
          <div className="field"><label htmlFor="d-name">{pageLabel("Device name", lang)}</label><input id="d-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Randy's Windows PC" required /></div>
          <div className="field"><label htmlFor="d-plat">{pageLabel("Platform", lang)}</label>
            <select id="d-plat" value={platform} onChange={(e) => setPlatform(e.target.value)}>
              <option value="windows">Windows</option><option value="macos">macOS</option><option value="linux">Linux</option>
            </select>
          </div>
          <button className="btn btn-primary" disabled={busy}>{pageLabel("Register", lang)}</button>
        </form>
      </div>

      <div className="card">
        <h3>{pageLabel("Devices", lang)}</h3>
        {!devices ? <p className="muted">{pageLabel("Loading…", lang)}</p> : devices.length === 0 ? <p className="muted small">{pageLabel("No devices registered.", lang)}</p> : (
          <div className="devices-list">
            {devices.map((d) => (
              <article className={`device-entry${selected?.device.id === d.id ? " device-entry-open" : ""}`} key={d.id}>
                <div className="device-entry-head">
                  <div className="device-entry-identity">
                    <strong className="device-entry-name">{d.name}</strong>
                    <span className="tiny muted">{d.platform} · agent {d.agentVersion}</span>
                  </div>
                  <span className={`badge ${d.status === "active" ? "badge-ok" : d.status === "revoked" ? "badge-danger" : "badge-warn"}`}>{uiLabel(d.status, lang)}</span>
                </div>
                <dl className="device-entry-facts">
                  <div><dt>{pageLabel("Last seen", lang)}</dt><dd>{d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : "never"}</dd></div>
                  <div><dt>{pageLabel("Approved roots", lang)}</dt><dd className="mono">{d.approvedRoots.join(", ") || "—"}</dd></div>
                </dl>
                <div className="device-entry-actions">
                  <button className="btn btn-sm" onClick={() => openDevice(d.id)}>{pageLabel("Manage", lang)}</button>
                  {d.status === "active" ? (
                    <>
                      <button className="btn btn-sm" onClick={() => setStatus(d.id, "paused")}>{pageLabel("Pause", lang)}</button>
                      <button className="btn btn-sm btn-danger" onClick={() => setStatus(d.id, "revoked")}>{pageLabel("Revoke", lang)}</button>
                    </>
                  ) : (
                    <button className="btn btn-sm btn-ok" onClick={() => setStatus(d.id, "active")}>{pageLabel("Activate", lang)}</button>
                  )}
                </div>
                {selected?.device.id === d.id && (
                  <div className="device-selected">
                    <div className="row between">
                      <h3 className="mb-0">{selected.device.name}</h3>
                      <button className="btn btn-sm" onClick={() => setSelected(null)}>{pageLabel("Close", lang)}</button>
                    </div>
                    <p className="tiny muted device-selected-summary">{pageLabel("Roots:", lang)}{" "}<span className="mono">{selected.device.approvedRoots.join(", ")}</span> · Apps: {selected.device.allowlistedApps.join(", ")}</p>
                    <div className="devices-command-form">
                      <div className="field"><label htmlFor="c-type">{pageLabel("Command", lang)}</label>
                        <select id="c-type" value={cmdType} onChange={(e) => setCmdType(e.target.value)}>
                          <option value="file.list">{pageLabel("List files", lang)}</option>
                          <option value="file.read">{pageLabel("Read file", lang)}</option>
                          <option value="file.create">{pageLabel("Create file", lang)}</option>
                          <option value="file.write">{pageLabel("Write file", lang)}</option>
                          <option value="app.launch">{pageLabel("Launch app", lang)}</option>
                          <option value="dev.status">{pageLabel("Device status", lang)}</option>
                        </select>
                      </div>
                      {cmdType === "app.launch" ? (
                        <div className="field"><label htmlFor="c-app">{pageLabel("App (allowlisted)", lang)}</label>
                          <select id="c-app" value={cmdApp} onChange={(e) => setCmdApp(e.target.value)}>
                            {selected.device.allowlistedApps.map((a) => <option key={a} value={a}>{a}</option>)}
                          </select>
                        </div>
                      ) : cmdType === "dev.status" ? null : (
                        <div className="field"><label htmlFor="c-path">{pageLabel("Path inside approved root", lang)}</label>
                          <input id="c-path" value={cmdPath} onChange={(e) => setCmdPath(e.target.value)} placeholder={selected.device.approvedRoots[0] + "/notes.txt"} /></div>
                      )}
                      <button className="btn btn-primary" onClick={() => sendCommand(selected.device.id)}>{pageLabel("Queue command", lang)}</button>
                    </div>
                    <p className="tiny muted mt-1">{pageLabel("Write/create/write commands execute on the device only if the signed command is valid and unexpired (5 minutes). Arbitrary shell is unavailable.", lang)}</p>

                    <h4 className="mt-2">{pageLabel("Recent commands", lang)}</h4>
                    {selected.commands.length === 0 ? <p className="muted small">{pageLabel("No commands yet.", lang)}</p> : (
                      <div className="devices-command-scroll" role="region" aria-label={pageLabel("Recent commands", lang)} tabIndex={0}>
                        <table className="devices-command-table">
                          <thead><tr><th>{pageLabel("Type", lang)}</th><th>{pageLabel("Status", lang)}</th><th>{pageLabel("Queued", lang)}</th><th>{pageLabel("Result", lang)}</th></tr></thead>
                          <tbody>
                            {selected.commands.map((c) => (
                              <tr key={c.id}>
                                <td className="mono tiny">{c.type}</td>
                                <td><span className={`badge ${c.status === "completed" ? "badge-ok" : c.status === "failed" ? "badge-danger" : "badge-warn"}`}>{uiLabel(c.status, lang)}</span></td>
                                <td className="tiny">{new Date(c.createdAt).toLocaleString()}</td>
                                <td className="tiny">{c.error || c.result?.summary || "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
