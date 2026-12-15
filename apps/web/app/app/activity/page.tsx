"use client";
import { useEffect, useState } from "react";

interface AuditRow {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorType: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  policyDecision: string;
  outcome: string;
  correlationId: string | null;
  detail?: Record<string, unknown>;
}

export default function ActivityPage() {
  const [events, setEvents] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    fetch("/api/audit?limit=200")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error?.message || "Could not load activity");
        setEvents(data.events);
      })
      .catch((e) => setError(e.message));
  }, []);

  const visible = (events || []).filter((e) => !filter || e.action.includes(filter) || e.outcome.includes(filter));

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">Audit</div>
          <h1 className="page-title">Activity history</h1>
          <div className="page-sub">Actor, action, policy decision and outcome. No secrets or sensitive payloads are recorded.</div>
        </div>
        <input
          className="inline-input"
          placeholder="Filter by action or outcome…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ minWidth: 240 }}
        />
      </div>
      {error && <div className="banner banner-danger">{error}</div>}
      <div className="card" style={{ overflowX: "auto" }}>
        {!events ? (
          <p className="muted">Loading…</p>
        ) : (
          <table>
            <thead>
              <tr><th>Time</th><th>Action</th><th>Target</th><th>Policy</th><th>Outcome</th><th>Correlation</th></tr>
            </thead>
            <tbody>
              {visible.map((e) => (
                <tr key={e.id}>
                  <td className="nowrap tiny">{new Date(e.createdAt).toLocaleString()}</td>
                  <td className="mono tiny">{e.action}</td>
                  <td className="tiny">{e.targetType ? `${e.targetType}:${e.targetId?.slice(-8)}` : "—"}</td>
                  <td><span className="badge">{e.policyDecision}</span></td>
                  <td>
                    <span className={`badge ${e.outcome === "success" ? "badge-ok" : e.outcome === "denied" ? "badge-danger" : e.outcome === "pending" ? "badge-warn" : ""}`}>
                      {e.outcome}
                    </span>
                  </td>
                  <td className="tiny mono">{e.correlationId?.slice(-10) || "—"}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr><td colSpan={6} className="muted">No audit events yet.</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
