"use client";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useState } from "react";

export function OwnerControls() {
  const { lang } = usePrefs();
  const [stop, setStop] = useState(false);
  const [cost, setCost] = useState<{ calls: number; tokensIn: number; tokensOut: number; costUsd: number; avgLatencyMs: number; p95LatencyMs: number } | null>(null);
  const [plan, setPlan] = useState<null | { dryRun: boolean; candidates: Record<string, number>; deleted?: Record<string, number> }>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [s, b] = await Promise.all([
      fetch("/api/admin/emergency-stop").then((r) => r.json().catch(() => ({}))),
      fetch("/api/admin/backup").then((r) => r.json().catch(() => ({}))),
    ]);
    if (typeof s.emergencyStop === "boolean") setStop(s.emergencyStop);
    if (b.cost) setCost(b.cost);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggleStop() {
    if (!confirm(stop ? "Turn OFF the emergency stop and resume LLM disclosure and automations?" : "Activate the emergency stop? All LLM disclosure and automations halt immediately until you turn it off.")) return;
    setBusy(true); setError(null); setMsg(null);
    const res = await fetch("/api/admin/emergency-stop", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ active: !stop }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || "Could not toggle emergency stop"); return; }
    setStop(Boolean(data.emergencyStop));
    setMsg(data.emergencyStop ? "Emergency stop is ACTIVE." : "Emergency stop turned off.");
  }

  async function runRetentionScan(execute: boolean) {
    if (execute && !confirm("Execute retention now? Old conversations/files/memory will be soft-deleted according to workspace retention days.")) return;
    setBusy(true); setError(null); setMsg(null);
    const res = await fetch("/api/admin/retention", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ execute }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || "Retention scan failed"); return; }
    setPlan(data.plan);
    setMsg(data.plan?.dryRun ? "Retention dry-run complete — nothing deleted." : "Retention executed.");
  }

  async function downloadBackup() {
    setBusy(true); setError(null);
    const res = await fetch("/api/admin/backup?download=1");
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || "Backup failed"); return; }
    const blob = new Blob([JSON.stringify(data.bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `cletus-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    URL.revokeObjectURL(url);
    setMsg(data.verified ? "Backup downloaded (checksum verified)." : "Backup downloaded (verification reported problems).");
  }

  return (
    <div className="card">
      <h3>{pageLabel("Owner controls", lang)}</h3>
      {error && <div className="banner banner-danger">{error}</div>}
      {msg && <div className="banner banner-ok">{msg}</div>}

      <div className="row between" style={{ alignItems: "center", marginTop: 8 }}>
        <div>
          <strong>{pageLabel("Emergency stop", lang)}</strong>
          <div className="small muted">{pageLabel("Halts all external LLM disclosure and automations immediately.", lang)}{" "}{stop ? <span className="badge badge-danger">{pageLabel("ACTIVE", lang)}</span> : <span className="badge badge-ok">{pageLabel("off", lang)}</span>}</div>
        </div>
        <button className={`btn ${stop ? "btn-ok" : "btn-danger"}`} onClick={toggleStop} disabled={busy}>{stop ? "Turn off" : "Activate"}</button>
      </div>

      <hr style={{ border: 0, borderTop: "1px solid var(--border, #e2e8f0)", margin: "14px 0" }} />

      <div className="row between" style={{ alignItems: "center" }}>
        <div>
          <strong>{pageLabel("Usage &amp; latency", lang)}</strong>
          <div className="small muted">
            {cost ? `${cost.calls} call(s) · ${cost.tokensIn} in / ${cost.tokensOut} out tokens · $${cost.costUsd.toFixed(4)} · avg ${cost.avgLatencyMs} ms · p95 ${cost.p95LatencyMs} ms` : "Loading…"}
          </div>
        </div>
      </div>

      <hr style={{ border: 0, borderTop: "1px solid var(--border, #e2e8f0)", margin: "14px 0" }} />

      <div>
        <strong>{pageLabel("Retention &amp; backup", lang)}</strong>
        <div className="small muted">{pageLabel("Run a retention dry-run first; audit events are only deleted when audit retention is explicitly configured. Backups include every collection for this workspace with a checksum.", lang)}</div>
        <div className="row mt-1">
          <button className="btn btn-sm" onClick={() => runRetentionScan(false)} disabled={busy}>{pageLabel("Retention dry-run", lang)}</button>
          <button className="btn btn-sm" onClick={() => runRetentionScan(true)} disabled={busy}>{pageLabel("Execute retention", lang)}</button>
          <button className="btn btn-sm" onClick={downloadBackup} disabled={busy}>{pageLabel("Download backup", lang)}</button>
        </div>
        {plan && (
          <div className="tiny muted mt-1">
            {pageLabel("Candidates:", lang)}{" "}{Object.entries(plan.candidates).filter(([, n]) => n > 0).map(([k, n]) => `${k}: ${n}`).join(", ") || "none"}
            {plan.deleted && <span> {pageLabel("· Deleted:", lang)}{" "}{Object.entries(plan.deleted).map(([k, n]) => `${k}: ${n}`).join(", ") || "none"}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
