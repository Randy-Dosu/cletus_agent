"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePrefs } from "@/components/Prefs";

interface EventRow {
  id: string;
  summary: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string | null;
  attendees: string[];
  htmlLink?: string | null;
}

export function CalendarTab() {
  const { t, lang } = usePrefs();
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ summary: "", start: "", end: "", attendees: "" });
  const [pending, setPending] = useState<{ approvalId: string; confirmation: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/calendar?max=20");
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setEvents(data.events || []);
      setConnected(true);
    } else if (res.status === 409) {
      setConnected(false);
      setEvents([]);
    } else {
      setError(data?.error?.message || "Could not load calendar");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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
    if (!res.ok) {
      setError(data?.error?.message || "Could not request event");
      return;
    }
    setPending({ approvalId: data.approvalId, confirmation: data.confirmation });
  }

  async function approveAndExecute(approvalId: string) {
    setBusy(true);
    const approveRes = await fetch(`/api/approvals/${approvalId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "approve" }) });
    if (!approveRes.ok) {
      const d = await approveRes.json().catch(() => ({}));
      setError(d?.error?.message || "Approval failed");
      setBusy(false);
      return;
    }
    const execRes = await fetch(`/api/approvals/${approvalId}/execute`, { method: "POST" });
    const execData = await execRes.json().catch(() => ({}));
    setBusy(false);
    if (!execRes.ok) {
      setError(execData?.error?.message || "Execution failed");
      return;
    }
    setPending(null);
    setNotice(lang === "es" ? "Evento creado en tu Google Calendar." : "Event created on your Google Calendar.");
    setForm({ summary: "", start: "", end: "", attendees: "" });
    load();
  }

  async function reject(approvalId: string) {
    await fetch(`/api/approvals/${approvalId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reject" }) });
    setPending(null);
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      {error && <div className="banner banner-danger" role="alert">{error}</div>}
      {notice && <div className="banner banner-ok" role="status">{notice}</div>}
      {!connected && (
        <div className="banner banner-warn">
          {lang === "es" ? "Google Calendar no está conectado. " : "Google Calendar is not connected. "}
          <Link href="/app/integrations">{lang === "es" ? "Conéctalo en Integraciones" : "Connect it in Integrations"}</Link>
        </div>
      )}

      {pending && (
        <section className="approval-detail-panel">
          <h2>{lang === "es" ? "Exactamente lo que se hará" : "Exactly what will happen"}</h2>
          <div className="approval-quote" style={{ whiteSpace: "pre-wrap" }}>{pending.confirmation}</div>
          <p className="tiny muted">{lang === "es" ? "La aprobación está vinculada a este evento exacto y caduca en 15 minutos." : "This approval is bound to this exact event and expires in 15 minutes."}</p>
          <div className="approval-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => approveAndExecute(pending.approvalId)}>{lang === "es" ? "Crear evento una vez" : "Create event once"}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => reject(pending.approvalId)}>{t("chat.doNotSend")}</button>
            <Link href="/app/approvals" className="btn-link">{lang === "es" ? "Abrir Aprobaciones" : "Open Approvals"}</Link>
          </div>
        </section>
      )}

      <section className="card">
        <h3>{lang === "es" ? "Solicitar un evento nuevo" : "Request a new event"}</h3>
        <p className="muted small">{lang === "es" ? "Crear un evento siempre te pide aprobar los detalles exactos primero." : "Creating an event always asks you to approve the exact details first."}</p>
        <form onSubmit={requestCreate}>
          <div className="row" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
            <div className="field grow" style={{ minWidth: 180 }}><label htmlFor="cal-title">{lang === "es" ? "Título" : "Title"}</label><input id="cal-title" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} required /></div>
            <div className="field" style={{ width: 200 }}><label htmlFor="cal-start">{lang === "es" ? "Inicio" : "Start"}</label><input id="cal-start" type="datetime-local" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} required /></div>
            <div className="field" style={{ width: 200 }}><label htmlFor="cal-end">{lang === "es" ? "Fin" : "End"}</label><input id="cal-end" type="datetime-local" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} required /></div>
          </div>
          <div className="field"><label htmlFor="cal-att">{lang === "es" ? "Asistentes (correos separados por comas, opcional)" : "Attendees (comma-separated emails, optional)"}</label><input id="cal-att" value={form.attendees} onChange={(e) => setForm({ ...form, attendees: e.target.value })} /></div>
          <button className="btn btn-primary" disabled={busy || !connected}>{busy ? t("common.working") : lang === "es" ? "Solicitar aprobación para crear" : "Request approval to create"}</button>
        </form>
      </section>

      <section className="card">
        <h3>{lang === "es" ? "Próximos eventos (7 días)" : "Upcoming (next 7 days)"}</h3>
        {events === null ? (
          <p className="muted">{t("common.loading")}</p>
        ) : events.length === 0 ? (
          <p className="muted small" style={{ marginBottom: 0 }}>{connected ? (lang === "es" ? "No se encontraron eventos." : "No events found.") : (lang === "es" ? "Conecta Google Calendar para ver tus eventos." : "Connect Google Calendar to see your events.")}</p>
        ) : (
          <div>
            {events.map((ev) => (
              <div key={ev.id} className="activity-row">
                <span className="activity-time">{ev.allDay ? new Date(ev.start).toLocaleDateString(lang === "es" ? "es-ES" : "en-GB", { day: "numeric", month: "short" }) : new Date(ev.start).toLocaleString(lang === "es" ? "es-ES" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                <span className="activity-title">
                  <strong>{ev.summary}</strong>
                  {ev.attendees.length > 0 && <span className="muted"> · {ev.attendees.join(", ")}</span>}
                </span>
                {ev.htmlLink && <a className="tiny" href={ev.htmlLink} target="_blank" rel="noreferrer">{lang === "es" ? "Abrir" : "Open"}</a>}
              </div>
            ))}
          </div>
        )}
        <p className="tiny muted" style={{ marginTop: 10, marginBottom: 0 }}>
          <Link href="/app/calendar">{lang === "es" ? "Abrir la página completa de calendario" : "Open the full Calendar page"}</Link>
        </p>
      </section>
    </div>
  );
}
