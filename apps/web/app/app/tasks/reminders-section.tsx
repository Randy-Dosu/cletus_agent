"use client";
import { pageLabel } from "@/lib/page-labels";
import { uiLabel } from "@/lib/ui-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useState } from "react";

interface NotificationRow {
  id: string;
  kind: string;
  title: string;
  body: string;
  status: string;
  scheduledFor: string;
  channel: string;
}
interface Prefs {
  emailEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  briefingEnabled: boolean;
}

export function RemindersPanel({ members }: { members: Array<{ userId: string; displayName: string | null }> }) {
  const { lang } = usePrefs();
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [form, setForm] = useState({ title: "", dueAt: "", recurrence: "none", priority: "normal", assigneeId: "" });
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [briefing, setBriefing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/notifications");
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setNotifications(data.notifications || []);
      setPrefs(data.prefs);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function addReminder(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fetch("/api/reminders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: form.title,
        dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
        recurrence: form.recurrence,
        priority: form.priority,
        kind: "reminder",
        assigneeId: form.assigneeId || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Could not create reminder");
      return;
    }
    setNotice("Reminder saved. Run the scheduler tick to deliver due reminders.");
    setForm({ title: "", dueAt: "", recurrence: "none", priority: "normal", assigneeId: "" });
    load();
  }

  async function runTick() {
    setBusy(true);
    const res = await fetch("/api/reminders", { method: "PUT" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) setNotice(`Scheduler tick: ${data.delivered} delivered, ${data.deferred} deferred (quiet hours), ${data.recurringCreated} next occurrences created.`);
    load();
  }

  async function savePrefs(patch: Partial<Prefs>) {
    const next = { ...(prefs as Prefs), ...patch };
    setPrefs(next);
    await fetch("/api/notifications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "update-prefs",
        emailEnabled: next.emailEnabled,
        quietHoursStart: next.quietHoursStart,
        quietHoursEnd: next.quietHoursEnd,
        briefingEnabled: next.briefingEnabled,
      }),
    });
  }

  async function makeBriefing() {
    const res = await fetch("/api/notifications", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "briefing" }) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setBriefing(data.briefing.body);
      load();
    }
  }

  return (
    <div className="card">
      <div className="row between">
        <h3 className="mb-0">{pageLabel("Reminders, quiet hours &amp; briefings", lang)}</h3>
        <div className="row">
          <button className="btn btn-sm" onClick={runTick} disabled={busy}>{pageLabel("Run scheduler tick", lang)}</button>
          <button className="btn btn-sm btn-primary" onClick={makeBriefing}>{pageLabel("Generate briefing", lang)}</button>
        </div>
      </div>
      {error && <div className="banner banner-danger mt-1">{error}</div>}
      {notice && <div className="banner banner-ok mt-1">{notice}</div>}
      {briefing && <div className="banner banner-info mt-1" style={{ whiteSpace: "pre-wrap" }}><strong>{pageLabel("Briefing", lang)}</strong>{"\n"}{briefing}</div>}

      <form onSubmit={addReminder} className="mt-2">
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field grow"><label htmlFor="r-title">{pageLabel("Reminder / task", lang)}</label><input id="r-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div>
          <div className="field" style={{ width: 210 }}><label htmlFor="r-due">{pageLabel("Due", lang)}</label><input id="r-due" type="datetime-local" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} /></div>
          <div className="field" style={{ width: 120 }}><label htmlFor="r-rec">{pageLabel("Repeats", lang)}</label>
            <select id="r-rec" value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value })}>
              <option value="none">{pageLabel("Once", lang)}</option><option value="daily">{pageLabel("Daily", lang)}</option><option value="weekly">{pageLabel("Weekly", lang)}</option><option value="monthly">{pageLabel("Monthly", lang)}</option>
            </select>
          </div>
          {members.length > 1 && (
            <div className="field" style={{ width: 160 }}><label htmlFor="r-assign">{pageLabel("Delegate to", lang)}</label>
              <select id="r-assign" value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
                <option value="">{pageLabel("Me", lang)}</option>
                {members.map((m) => <option key={m.userId} value={m.userId}>{m.displayName || m.userId.slice(-6)}</option>)}
              </select>
            </div>
          )}
          <button className="btn btn-primary" disabled={busy}>{pageLabel("Add", lang)}</button>
        </div>
      </form>

      {prefs && (
        <div className="row mt-2" style={{ gap: 18 }}>
          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 400 }}>
            <input type="checkbox" checked={prefs.emailEnabled} onChange={(e) => savePrefs({ emailEnabled: e.target.checked })} style={{ width: "auto" }} />
            {pageLabel("Email notifications (outbox)", lang)}{" "}</label>
          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 400 }}>
            {pageLabel("Quiet start", lang)}{" "}<input className="inline-input" style={{ width: 90 }} value={prefs.quietHoursStart || ""} onChange={(e) => savePrefs({ quietHoursStart: e.target.value || null })} placeholder="22:00" />
          </label>
          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 400 }}>
            {pageLabel("Quiet end", lang)}{" "}<input className="inline-input" style={{ width: 90 }} value={prefs.quietHoursEnd || ""} onChange={(e) => savePrefs({ quietHoursEnd: e.target.value || null })} placeholder="07:00" />
          </label>
        </div>
      )}

      <h4 className="mt-2">{pageLabel("Notifications", lang)}</h4>
      {notifications.length === 0 ? <p className="muted small">{pageLabel("No notifications yet.", lang)}</p> : (
        <table>
          <thead><tr><th>{pageLabel("When", lang)}</th><th>{pageLabel("Title", lang)}</th><th>{pageLabel("Kind", lang)}</th><th>{pageLabel("Channel", lang)}</th><th>{pageLabel("Status", lang)}</th></tr></thead>
          <tbody>
            {notifications.slice(0, 15).map((n) => (
              <tr key={n.id}>
                <td className="tiny nowrap">{new Date(n.scheduledFor).toLocaleString()}</td>
                <td className="tiny"><strong>{n.title}</strong><div className="muted">{n.body}</div></td>
                <td><span className="badge">{uiLabel(n.kind, lang)}</span></td>
                <td className="tiny">{uiLabel(n.channel, lang)}</td>
                <td><span className={`badge ${n.status === "delivered" ? "badge-ok" : n.status === "pending" ? "badge-warn" : ""}`}>{uiLabel(n.status, lang)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
