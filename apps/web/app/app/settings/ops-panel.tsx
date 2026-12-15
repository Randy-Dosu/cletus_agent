"use client";
import { uiLabel } from "@/lib/ui-labels";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useState } from "react";

interface Snapshot {
  generatedAt: string;
  queue: { queued: number; running: number; failed: number; done: number; oldestQueuedAt: string | null; failureRate: number };
  providers: Array<{ provider: string; calls: number; deniedPolicy: number; blockedSecret: number; errors: number; avgLatencyMs: number | null; lastCallAt: string | null }>;
  spend: { monthlyBudgetUsd: number; spentUsd: number; utilisationPct: number; budgetState: string };
  tasks: { total: number; completed: number; failed: number; awaitingApproval: number; running: number; paused: number; completionRate: number };
  approvals: { pending: number; oldestPendingAt: string | null; expired: number };
  agents: { devices: number; activeDevices: number; staleDevices: number; integrationsConnected: number; integrationsErrored: number };
  alerts: Array<{ level: string; code: string; message: string }>;
}
interface Anomaly { id: string; action: string; actorId: string | null; outcome: string; policyDecision: string | null; createdAt: string }
interface ChangeRow { id: string; changeType: string; summary: string; adrReference: string; createdAt: string }
interface Metric { id: string; label: string; formula: string }

export function OpsPanel() {
  const { lang } = usePrefs();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [anomalies, setAnomalies] = useState<Anomaly[]>([]);
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [form, setForm] = useState({ changeType: "other", summary: "", adrReference: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showMetrics, setShowMetrics] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/ops");
    const data = await res.json().catch(() => ({}));
    if (res.ok) { setSnap(data.snapshot); setAnomalies(data.anomalies || []); setChanges(data.changes || []); setMetrics(data.metrics || []); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function runAction(url: string, body: unknown) {
    setBusy(true); setError(null); setMsg(null);
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || "Action failed"); return null; }
    return data;
  }

  async function tickJobs() {
    setBusy(true); setError(null); setMsg(null);
    const res = await fetch("/api/cron/tick", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || "Tick failed (CRON_SECRET may be required in cloud mode)"); return; }
    setMsg(`Worker tick: ${data.processed} processed, ${data.failed} failed.`);
    load();
  }

  async function recover() {
    const data = await runAction("/api/admin/jobs", { action: "recover" });
    if (data) { setMsg(`Recovery: ${data.tasksRecovered} task(s), ${data.workflowsPaused} workflow(s), ${data.approvalsExpired} expired approval(s).`); load(); }
  }

  async function recordChange(e: React.FormEvent) {
    e.preventDefault();
    const data = await runAction("/api/admin/ops", form);
    if (data) { setMsg("Change record saved."); setForm({ changeType: "other", summary: "", adrReference: "" }); load(); }
  }

  const tone = (level: string) => (level === "critical" ? "banner-danger" : level === "warn" ? "banner-warn" : "banner-info");

  return (
    <div className="card">
      <div className="row between">
        <h3 className="mb-0">{pageLabel("Operations", lang)}</h3>
        <div className="row">
          <button className="btn btn-sm" onClick={tickJobs} disabled={busy}>{pageLabel("Run worker tick", lang)}</button>
          <button className="btn btn-sm" onClick={recover} disabled={busy}>{pageLabel("Recover interrupted work", lang)}</button>
          <button className="btn btn-sm" onClick={load} disabled={busy}>{pageLabel("Refresh", lang)}</button>
        </div>
      </div>
      {error && <div className="banner banner-danger mt-1">{error}</div>}
      {msg && <div className="banner banner-ok mt-1">{msg}</div>}

      {snap && (
        <>
          {snap.alerts.length > 0 && (
            <div className="mt-2">
              {snap.alerts.map((a, i) => <div key={i} className={`banner ${tone(a.level)}`} style={{ marginBottom: 6 }}><strong>{a.code}</strong> — {a.message}</div>)}
            </div>
          )}
          <div className="row mt-2" style={{ gap: 24, flexWrap: "wrap" }}>
            <div><div className="tiny muted">{pageLabel("Queue", lang)}</div><strong>{snap.queue.queued}</strong> {pageLabel("queued ·", lang)}{" "}{snap.queue.running} {pageLabel("running ·", lang)}{" "}{snap.queue.failed} {pageLabel("failed", lang)}</div>
            <div><div className="tiny muted">{pageLabel("Spend", lang)}</div><strong>${snap.spend.spentUsd.toFixed(4)}</strong> / ${snap.spend.monthlyBudgetUsd} ({snap.spend.utilisationPct}%)</div>
            <div><div className="tiny muted">{pageLabel("Tasks", lang)}</div><strong>{snap.tasks.completed}</strong>/{snap.tasks.total} {pageLabel("completed ·", lang)}{" "}{snap.tasks.awaitingApproval} {pageLabel("awaiting approval", lang)}</div>
            <div><div className="tiny muted">{pageLabel("Approvals", lang)}</div><strong>{snap.approvals.pending}</strong> {pageLabel("pending ·", lang)}{" "}{snap.approvals.expired} {pageLabel("expired", lang)}</div>
            <div><div className="tiny muted">{pageLabel("Agents", lang)}</div><strong>{snap.agents.activeDevices}</strong>/{snap.agents.devices} {pageLabel("devices online ·", lang)}{" "}{snap.agents.integrationsConnected} {pageLabel("integrations", lang)}</div>
          </div>

          {snap.providers.length > 0 && (
            <table className="mt-2">
              <thead><tr><th>{pageLabel("Provider", lang)}</th><th>{pageLabel("Calls", lang)}</th><th>{pageLabel("Policy denials", lang)}</th><th>{pageLabel("Secret blocks", lang)}</th><th>{pageLabel("Errors", lang)}</th><th>{pageLabel("Avg latency", lang)}</th></tr></thead>
              <tbody>
                {snap.providers.map((p) => (
                  <tr key={p.provider}>
                    <td><span className="badge">{p.provider}</span></td>
                    <td>{p.calls}</td>
                    <td>{p.deniedPolicy}</td>
                    <td>{p.blockedSecret}</td>
                    <td>{p.errors}</td>
                    <td>{p.avgLatencyMs != null ? `${p.avgLatencyMs} ms` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      <h4 className="mt-2">{pageLabel("Anomalous / blocked actions (last 7 days)", lang)}</h4>
      {anomalies.length === 0 ? <p className="muted small">{pageLabel("No anomalous actions recorded.", lang)}</p> : (
        <table>
          <thead><tr><th>{pageLabel("When", lang)}</th><th>{pageLabel("Action", lang)}</th><th>{pageLabel("Decision", lang)}</th><th>{pageLabel("Outcome", lang)}</th></tr></thead>
          <tbody>
            {anomalies.slice(0, 12).map((a) => (
              <tr key={a.id}>
                <td className="tiny nowrap">{new Date(a.createdAt).toLocaleString()}</td>
                <td className="tiny">{a.action}</td>
                <td className="tiny">{a.policyDecision ? uiLabel(a.policyDecision, lang) : "—"}</td>
                <td><span className={`badge ${a.outcome === "denied" || a.outcome === "failure" ? "badge-danger" : ""}`}>{uiLabel(a.outcome, lang)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h4 className="mt-2">{pageLabel("Change control", lang)}</h4>
      <div className="small muted">{pageLabel("Changes to classification, LLM policy, retention, provider allowlists, the approval matrix, agent privileges or tenant boundaries require an ADR reference.", lang)}</div>
      <form onSubmit={recordChange} className="mt-1">
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ width: 200 }}><label htmlFor="cc-type">{pageLabel("Change type", lang)}</label>
            <select id="cc-type" value={form.changeType} onChange={(e) => setForm({ ...form, changeType: e.target.value })}>
              <option value="other">{uiLabel("other", lang)}</option>
              <option value="classification">{uiLabel("classification", lang)}</option>
              <option value="llm_policy">{uiLabel("llm_policy", lang)}</option>
              <option value="retention">{uiLabel("retention", lang)}</option>
              <option value="provider_allowlist">{uiLabel("provider_allowlist", lang)}</option>
              <option value="approval_matrix">{uiLabel("approval_matrix", lang)}</option>
              <option value="agent_privileges">{uiLabel("agent_privileges", lang)}</option>
              <option value="tenant_boundary">{uiLabel("tenant_boundary", lang)}</option>
            </select>
          </div>
          <div className="field grow"><label htmlFor="cc-sum">{pageLabel("Summary", lang)}</label><input id="cc-sum" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} required /></div>
          <div className="field" style={{ width: 180 }}><label htmlFor="cc-adr">{pageLabel("ADR reference", lang)}</label><input id="cc-adr" value={form.adrReference} onChange={(e) => setForm({ ...form, adrReference: e.target.value })} placeholder="ADR-015" /></div>
          <button className="btn btn-primary" disabled={busy}>{pageLabel("Record", lang)}</button>
        </div>
      </form>
      {changes.length > 0 && (
        <table className="mt-1">
          <thead><tr><th>{pageLabel("When", lang)}</th><th>{pageLabel("Type", lang)}</th><th>{pageLabel("Summary", lang)}</th><th>{pageLabel("ADR", lang)}</th></tr></thead>
          <tbody>
            {changes.slice(0, 10).map((c) => (
              <tr key={c.id}>
                <td className="tiny nowrap">{new Date(c.createdAt).toLocaleDateString()}</td>
                <td><span className="badge">{c.changeType}</span></td>
                <td className="small">{c.summary}</td>
                <td className="tiny">{c.adrReference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="mt-2">
        <button className="btn btn-sm" onClick={() => setShowMetrics(!showMetrics)}>{showMetrics ? "Hide" : "Show"} {pageLabel("success metric definitions", lang)}</button>
        {showMetrics && <ul className="small muted" style={{ margin: "8px 0 0 18px" }}>{metrics.map((m) => <li key={m.id}><strong>{m.label}</strong>: {m.formula}</li>)}</ul>}
      </div>
    </div>
  );
}
