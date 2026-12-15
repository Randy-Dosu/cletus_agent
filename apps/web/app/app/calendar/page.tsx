"use client";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useState } from "react";

interface EventRow { id: string; summary: string; start: string; end: string; allDay: boolean; location?: string | null; attendees: string[]; htmlLink?: string | null }

export default function CalendarPage() {
  const { lang } = usePrefs();
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ summary: "", start: "", end: "", attendees: "" });
  const [pending, setPending] = useState<{ approvalId: string; confirmation: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/calendar?max=30${query ? `&q=${encodeURIComponent(query)}` : ""}`);
    const data = await res.json().catch(() => ({}));
    if (res.ok) { setEvents(data.events || []); setConnected(true); }
    else if (res.status === 409) { setConnected(false); setEvents([]); }
    else setError(data?.error?.message || pageLabel("Could not load calendar", lang));
  }, [query]);

  useEffect(() => { load(); }, [load]);

  async function requestCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        summary: form.summary,
        start: form.start ? new Date(form.start).toISOString() : "",
        end: form.end ? new Date(form.end).toISOString() : "",
        attendees: form.attendees.split(",").map((s) => s.trim()).filter(Boolean),
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || pageLabel("Could not request event", lang)); return; }
    setPending({ approvalId: data.approvalId, confirmation: data.confirmation });
  }

  async function approveAndExecute(approvalId: string) {
    // Step 1: approve in the inbox (owner-only permission)
    const approveRes = await fetch(`/api/approvals/${approvalId}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "approve" }),
    });
    if (!approveRes.ok) {
      const d = await approveRes.json().catch(() => ({}));
      setError(d?.error?.message || pageLabel("Approval failed", lang));
      return;
    }
    // Step 2: execute the exact approved action
    const execRes = await fetch(`/api/approvals/${approvalId}/execute`, { method: "POST" });
    const execData = await execRes.json().catch(() => ({}));
    if (!execRes.ok) { setError(execData?.error?.message || pageLabel("Execution failed", lang)); return; }
    setPending(null);
    setNotice(pageLabel("Event created on your Google Calendar.", lang));
    setForm({ summary: "", start: "", end: "", attendees: "" });
    load();
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Calendar", lang)}</div>
          <h1 className="page-title">{pageLabel("Calendar", lang)}</h1>
          <div className="page-sub">{pageLabel("Read upcoming events from a connected Google Calendar. Creating an event always asks for approval of the exact details first.", lang)}</div>
        </div>
        <input placeholder={pageLabel("Filter events…", lang)} value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 220 }} />
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="banner banner-ok" style={{ marginBottom: 12 }}>{notice}</div>}

      {!connected && (
        <div className="banner banner-warn" style={{ marginBottom: 12 }}>
          {pageLabel("Google Calendar is not connected.", lang)}{" "}<a href="/app/integrations">{pageLabel("Connect it in Integrations", lang)}</a> {pageLabel("(requires GOOGLE_CLIENT_ID/SECRET on the server).", lang)}{" "}</div>
      )}

      {pending && (
        <div className="card">
          <h3>{pageLabel("Approve event creation", lang)}</h3>
          <pre className="code-block small" style={{ whiteSpace: "pre-wrap" }}>{pending.confirmation}</pre>
          <div className="row mt-1">
            <button className="btn btn-primary" onClick={() => approveAndExecute(pending.approvalId)}>{pageLabel("Approve &amp; create event", lang)}</button>
            <button className="btn" onClick={() => setPending(null)}>{pageLabel("Cancel", lang)}</button>
            <a className="btn btn-sm" href={`/app/approvals`}>{pageLabel("Open approval inbox", lang)}</a>
          </div>
          <div className="tiny muted mt-1">{pageLabel("Approvals are bound to this exact event (hash) and expire after 15 minutes.", lang)}</div>
        </div>
      )}

      <div className="card">
        <h3>{pageLabel("Request a new event", lang)}</h3>
        <form onSubmit={requestCreate}>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div className="field grow"><label htmlFor="cal-title">{pageLabel("Title", lang)}</label><input id="cal-title" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} required /></div>
            <div className="field" style={{ width: 210 }}><label htmlFor="cal-start">{pageLabel("Start", lang)}</label><input id="cal-start" type="datetime-local" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} required /></div>
            <div className="field" style={{ width: 210 }}><label htmlFor="cal-end">{pageLabel("End", lang)}</label><input id="cal-end" type="datetime-local" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} required /></div>
          </div>
          <div className="field"><label htmlFor="cal-att">{pageLabel("Attendees (comma-separated emails, optional)", lang)}</label><input id="cal-att" value={form.attendees} onChange={(e) => setForm({ ...form, attendees: e.target.value })} /></div>
          <button className="btn btn-primary" disabled={busy || !connected}>{pageLabel("Request approval to create", lang)}</button>
        </form>
      </div>

      <div className="card">
        <h3>{pageLabel("Upcoming (next 7 days)", lang)}</h3>
        {events === null ? <p className="muted">{pageLabel("Loading…", lang)}</p> : events.length === 0 ? <p className="muted small">{connected ? pageLabel("No events found.", lang) : pageLabel("Connect Google Calendar to see your events.", lang)}</p> : (
          <table>
            <thead><tr><th>{pageLabel("When", lang)}</th><th>{pageLabel("Event", lang)}</th><th>{pageLabel("Attendees", lang)}</th></tr></thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.id}>
                  <td className="tiny nowrap">{ev.allDay ? new Date(ev.start).toLocaleDateString() : `${new Date(ev.start).toLocaleString()} → ${new Date(ev.end).toLocaleTimeString()}`}</td>
                  <td><strong>{ev.summary}</strong>{ev.location && <div className="tiny muted">{ev.location}</div>}{ev.htmlLink && <a className="tiny" href={ev.htmlLink} target="_blank" rel="noreferrer">{pageLabel("Open in Google Calendar", lang)}</a>}</td>
                  <td className="tiny muted">{ev.attendees.join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
