"use client";
import { useCallback, useEffect, useState } from "react";
import { RemindersPanel } from "./reminders-section";

interface TaskRow {
  id: string;
  title: string;
  goal: string;
  status: string;
  riskLevel: string;
  requiresApproval: boolean;
  dueAt?: string | null;
  priority?: string | null;
  resultSummary?: string | null;
  createdAt: string;
}
interface StepRow {
  id: string;
  index: number;
  title: string;
  status: string;
  kind: string;
  toolName?: string | null;
  result?: string | null;
  error?: string | null;
}

export default function TasksPage() {
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [members, setMembers] = useState<Array<{ userId: string; displayName: string | null }>>([]);
  const [selected, setSelected] = useState<{ task: TaskRow; steps: StepRow[] } | null>(null);
  const [form, setForm] = useState({ title: "", goal: "", dueAt: "", priority: "normal" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/tasks");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setTasks(data.tasks);
  }, []);

  useEffect(() => {
    load();
    fetch("/api/members").then((r) => r.json()).then((d) => { if (Array.isArray(d.members)) setMembers(d.members.map((m: { userId: string; displayName: string | null }) => ({ userId: m.userId, displayName: m.displayName }))); }).catch(() => undefined);
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...form, dueAt: form.dueAt || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Could not create task");
      return;
    }
    setForm({ title: "", goal: "", dueAt: "", priority: "normal" });
    await load();
    // Kick the worker (demo mode convenience; production uses a scheduler)
    await fetch("/api/cron/tick", { method: "POST" });
    await load();
    openTask(data.task.id);
  }

  async function openTask(id: string) {
    const res = await fetch(`/api/tasks/${id}`);
    const data = await res.json().catch(() => ({}));
    if (res.ok) setSelected({ task: data.task, steps: data.steps });
  }

  async function cancelTask(id: string) {
    await fetch(`/api/tasks/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ cancel: true }) });
    await load();
    if (selected?.task.id === id) openTask(id);
  }

  async function tick() {
    await fetch("/api/cron/tick", { method: "POST" });
    await load();
    if (selected) openTask(selected.task.id);
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">Tasks</div>
          <h1 className="page-title">Tasks and plans</h1>
          <div className="page-sub">Plans show steps, risks, approvals and verified outcomes. Cancel any time.</div>
        </div>
        <button className="btn btn-sm" onClick={tick}>Run queue tick</button>
      </div>

      <div className="card">
        <h3>New task</h3>
        <form onSubmit={create}>
          <div className="row">
            <div className="field grow"><label htmlFor="t-title">Title</label><input id="t-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div>
            <div className="field" style={{ width: 190 }}><label htmlFor="t-due">Due (optional)</label><input id="t-due" type="date" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} /></div>
            <div className="field" style={{ width: 130 }}><label htmlFor="t-pri">Priority</label>
              <select id="t-pri" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option>
              </select>
            </div>
          </div>
          <div className="field"><label htmlFor="t-goal">Goal / instruction</label>
            <textarea id="t-goal" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder="e.g. Remind me tomorrow to send the invoice" required />
          </div>
          {error && <div className="banner banner-danger" style={{ marginBottom: 10 }}>{error}</div>}
          <button className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create & run plan"}</button>
        </form>
      </div>

      <div className="card">
        <h3>All tasks</h3>
        {!tasks ? <p className="muted">Loading…</p> : tasks.length === 0 ? <p className="muted small">No tasks yet.</p> : (
          <table>
            <thead><tr><th>Task</th><th>Status</th><th>Risk</th><th>Due</th><th></th></tr></thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id}>
                  <td><strong>{t.title}</strong><div className="tiny muted">{t.goal.slice(0, 100)}</div></td>
                  <td><span className={`badge ${t.status === "completed" ? "badge-ok" : ["failed", "cancelled"].includes(t.status) ? "badge-danger" : ["awaiting_approval", "queued"].includes(t.status) ? "badge-warn" : "badge-brand"}`}>{t.status}</span></td>
                  <td><span className="badge">{t.riskLevel}</span></td>
                  <td className="tiny">{t.dueAt ? new Date(t.dueAt).toLocaleString() : "—"}</td>
                  <td className="right">
                    <button className="btn btn-sm" onClick={() => openTask(t.id)}>Open</button>{" "}
                    {!["completed", "cancelled", "failed"].includes(t.status) && (
                      <button className="btn btn-sm btn-danger" onClick={() => cancelTask(t.id)}>Cancel</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <RemindersPanel members={members} />

      {selected && (
        <div className="card">
          <div className="row between">
            <h3 className="mb-0">{selected.task.title}</h3>
            <button className="btn btn-sm" onClick={() => setSelected(null)}>Close</button>
          </div>
          <p className="small muted">{selected.task.goal}</p>
          <table>
            <thead><tr><th>#</th><th>Step</th><th>Kind</th><th>Status</th><th>Result</th></tr></thead>
            <tbody>
              {selected.steps.map((s) => (
                <tr key={s.id}>
                  <td>{s.index + 1}</td>
                  <td><strong>{s.title}</strong><div className="tiny muted">{s.kind}{s.toolName ? ` · ${s.toolName}` : ""}</div></td>
                  <td><span className="badge">{s.kind}</span></td>
                  <td><span className={`badge ${s.status === "completed" ? "badge-ok" : s.status === "failed" ? "badge-danger" : s.status === "awaiting_approval" ? "badge-warn" : ""}`}>{s.status}</span></td>
                  <td className="tiny" style={{ maxWidth: 360, whiteSpace: "pre-wrap" }}>{s.error ? `⚠ ${s.error}` : s.result?.slice(0, 300) || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {selected.task.resultSummary && (
            <div className="banner banner-info mt-2" style={{ whiteSpace: "pre-wrap" }}>{selected.task.resultSummary}</div>
          )}
        </div>
      )}
    </div>
  );
}
