"use client";
import { useCallback, useEffect, useState } from "react";

interface ApprovalRow {
  id: string;
  kind: string;
  status: string;
  purpose: string;
  provider: string | null;
  model: string | null;
  riskLevel: string;
  actionHash: string;
  createdAt: string;
  expiresAt: string;
  dataSummary: { classification: string; categories: string[]; sourceItems: string[]; preview: string; minimizedPreview: string; uncertainty?: string | null };
  taskId?: string | null;
  conversationId?: string | null;
}

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<ApprovalRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/approvals");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setApprovals(data.approvals);
    else setError(data?.error?.message || "Could not load approvals");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function decide(a: ApprovalRow, action: "approve" | "reject") {
    setBusyId(a.id);
    setError(null);
    setResult(null);
    const res = await fetch(`/api/approvals/${a.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, expectedHash: a.actionHash }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error?.message || "Decision failed");
      setBusyId(null);
      load();
      return;
    }
    if (action === "approve") {
      // Execute immediately for task-bound or conversation-bound approvals (exact request already bound by hash).
      const exec = await fetch(`/api/approvals/${a.id}/execute`, { method: "POST" });
      const execData = await exec.json().catch(() => ({}));
      setResult(exec.ok ? `Executed (${execData.kind}${execData.status ? `: ${execData.status}` : ""}).` : execData?.error?.message || "Execution failed");
      if (exec.ok && execData.kind === "task" && execData.needsApproval) {
        setResult(`Approved one step; next step requires another approval (${execData.needsApproval.approvalId}).`);
      }
    } else {
      setResult("Rejected. Nothing was sent or executed.");
    }
    setBusyId(null);
    load();
  }

  const pending = (approvals || []).filter((a) => a.status === "pending");
  const history = (approvals || []).filter((a) => a.status !== "pending");

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">Approvals</div>
          <h1 className="page-title">Approval inbox</h1>
          <div className="page-sub">Each approval is bound to an exact action hash, actor and expiry. Any change requires fresh approval.</div>
        </div>
        <button className="btn btn-sm" onClick={load}>Refresh</button>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {result && <div className="banner banner-ok" style={{ marginBottom: 12 }}>{result}</div>}

      <div className="card">
        <h3>Pending ({pending.length})</h3>
        {!approvals ? (
          <p className="muted">Loading…</p>
        ) : pending.length === 0 ? (
          <p className="muted small">No pending approvals.</p>
        ) : (
          pending.map((a) => (
            <div key={a.id} className="card" style={{ boxShadow: "none", marginBottom: 12 }}>
              <div className="row between">
                <div>
                  <strong>{a.purpose}</strong>{" "}
                  <span className="badge badge-brand">{a.kind}</span>{" "}
                  <span className="badge badge-warn">{a.dataSummary.classification}</span>{" "}
                  <span className="badge">{a.riskLevel}</span>
                </div>
                <span className="tiny muted">expires {new Date(a.expiresAt).toLocaleTimeString()}</span>
              </div>
              <table style={{ marginTop: 8 }}>
                <tbody>
                  <tr><th style={{ width: 160 }}>Provider / model</th><td>{a.provider || "—"} / {a.model || "—"}</td></tr>
                  <tr><th>Data categories</th><td>{a.dataSummary.categories.join(", ") || "unknown"}</td></tr>
                  <tr><th>Source items</th><td>{a.dataSummary.sourceItems.join(", ")}</td></tr>
                  <tr><th>Preview (minimised)</th><td><code className="tiny" style={{ whiteSpace: "pre-wrap" }}>{a.dataSummary.minimizedPreview.slice(0, 600)}</code></td></tr>
                  <tr><th>Uncertainty</th><td className="tiny">{a.dataSummary.uncertainty || "—"}</td></tr>
                  <tr><th>Action hash</th><td className="mono tiny">{a.actionHash.slice(0, 24)}…</td></tr>
                </tbody>
              </table>
              <div className="row mt-1">
                <button className="btn btn-ok btn-sm" disabled={busyId === a.id} onClick={() => decide(a, "approve")}>Approve exact request</button>
                <button className="btn btn-danger btn-sm" disabled={busyId === a.id} onClick={() => decide(a, "reject")}>Reject</button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="card">
        <h3>History</h3>
        {history.length === 0 ? (
          <p className="muted small">No past approvals.</p>
        ) : (
          <table>
            <thead><tr><th>Created</th><th>Purpose</th><th>Kind</th><th>Status</th><th>Provider</th></tr></thead>
            <tbody>
              {history.map((a) => (
                <tr key={a.id}>
                  <td className="tiny nowrap">{new Date(a.createdAt).toLocaleString()}</td>
                  <td className="tiny">{a.purpose}</td>
                  <td><span className="badge">{a.kind}</span></td>
                  <td><span className={`badge ${a.status === "approved" ? "badge-ok" : a.status === "consumed" ? "badge-brand" : a.status === "rejected" ? "badge-danger" : "badge-warn"}`}>{a.status}</span></td>
                  <td className="tiny">{a.provider}/{a.model}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
