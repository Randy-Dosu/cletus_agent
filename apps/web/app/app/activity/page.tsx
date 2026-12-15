"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Download, Hourglass, ShieldOff, X } from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { dayBucket, fmtDateTime, fmtTime } from "@/lib/format";

interface AuditRow {
  id: string;
  actorId: string | null;
  actorType: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  policyDecision: string;
  outcome: string;
  createdAt: string;
  detail?: Record<string, unknown>;
}

type Filter = "all" | "ai" | "blocked" | "changes";

function classify(action: string): Exclude<Filter, "all"> | "other" {
  if (action.startsWith("llm.call") || action === "llm.request_blocked_secret" || action.startsWith("llm.")) return "ai";
  if (action === "llm.request_blocked_secret" || action === "policy.denied" || action.includes("blocked") || action.startsWith("security.")) return "blocked";
  if (action.startsWith("approval.") || action.startsWith("task.") || action.startsWith("reminder.") || action.startsWith("account.") || action.startsWith("workspace.") || action.startsWith("external.") || action.startsWith("tool.") || action.startsWith("file.")) return "changes";
  return "other";
}

/** Plain-language titles for audit actions — never include private content. */
function describe(action: string, outcome: string, lang: "en" | "es"): { title: string; kind: "approved" | "blocked" | "delivered" | "expired" | "info" } {
  const es = lang === "es";
  switch (action) {
    case "llm.call_auto_allowed":
      return { title: es ? "Respuesta de IA generada" : "AI reply generated", kind: "delivered" };
    case "llm.call_approved":
      return { title: es ? "Aprobado por ti · enviado al proveedor de IA" : "Approved by you · sent to the AI provider", kind: "approved" };
    case "llm.request_blocked_secret":
      return { title: es ? "Bloqueado (no se envió): parecía una contraseña o clave" : "Blocked (not sent): looked like a password or key", kind: "blocked" };
    case "approval.created":
      return { title: es ? "Aprobación solicitada" : "Approval requested", kind: "info" };
    case "approval.approved":
      return { title: es ? "Aprobado por ti" : "Approved by you", kind: "approved" };
    case "approval.rejected":
      return { title: es ? "Rechazado por ti · no se envió" : "Declined by you · not sent", kind: "blocked" };
    case "approval.expired":
      return { title: es ? "La solicitud caducó · no se envió nada" : "Request expired · nothing was sent", kind: "expired" };
    case "external.action.executed":
    case "external.calendar.create_event":
    case "external.gmail.send_message":
    case "external.github.create_issue":
    case "external.github.create_comment":
      return { title: es ? "Acción externa entregada" : "External action delivered", kind: "delivered" };
    case "task.created":
      return { title: es ? "Tarea creada" : "Task created", kind: "info" };
    case "task.completed":
      return { title: es ? "Tarea completada" : "Task completed", kind: "delivered" };
    case "task.reopened":
      return { title: es ? "Tarea reabierta" : "Task reopened", kind: "info" };
    case "task.cancelled":
      return { title: es ? "Tarea detenida" : "Task stopped", kind: "info" };
    case "task.awaiting_approval":
      return { title: es ? "Tarea esperando tu aprobación" : "Task waiting for your approval", kind: "info" };
    case "task.partially_completed":
      return { title: es ? "Tarea completada en parte" : "Task partly completed", kind: "expired" };
    case "task.failed":
      return { title: es ? "La tarea no se completó" : "Task did not complete", kind: "blocked" };
    case "task.verify_failed":
      return { title: es ? "Comprobación de la tarea fallida" : "Task check failed", kind: "blocked" };
    case "reminder.delivered":
      return { title: es ? "Recordatorio entregado" : "Reminder delivered", kind: "delivered" };
    case "reminder.deferred_quiet_hours":
      return { title: es ? "Recordatorio aplazado (horas de silencio)" : "Reminder held (quiet hours)", kind: "info" };
    case "account.deletion_scheduled":
      return { title: es ? "Eliminación de cuenta programada" : "Account deletion scheduled", kind: "info" };
    case "account.deletion_cancelled":
      return { title: es ? "Eliminación de cuenta cancelada" : "Account deletion cancelled", kind: "info" };
    case "account.deleted":
      return { title: es ? "Cuenta eliminada" : "Account deleted", kind: "info" };
    case "auth.login":
      return { title: es ? "Inicio de sesión" : "Signed in", kind: "info" };
    case "auth.login_failed":
      return { title: es ? "Intento de inicio de sesión fallido" : "Failed sign-in attempt", kind: "blocked" };
    case "auth.logout":
      return { title: es ? "Sesión cerrada" : "Signed out", kind: "info" };
    case "workspace.settings_updated":
      return { title: es ? "Ajustes del espacio actualizados" : "Workspace settings updated", kind: "info" };
    case "file.uploaded":
      return { title: es ? "Archivo subido" : "File uploaded", kind: "info" };
    case "file.processed":
      return { title: es ? "Archivo analizado" : "File analysed", kind: "info" };
    case "file.deleted":
      return { title: es ? "Archivo eliminado" : "File deleted", kind: "info" };
    case "policy.denied":
      return { title: es ? "Bloqueado por política" : "Blocked by policy", kind: "blocked" };
    default: {
      if (action.startsWith("llm.")) {
        if (outcome === "blocked" || outcome === "denied") return { title: es ? "Bloqueado (no se envió)" : "Blocked (not sent)", kind: "blocked" };
        if (outcome === "success") return { title: es ? "Respuesta de IA generada" : "AI reply generated", kind: "delivered" };
      }
      if (action.startsWith("external.")) {
        return { title: action.replace(/^external\./, "").replace(/[._]/g, " "), kind: outcome === "success" ? "delivered" : "blocked" };
      }
      return { title: action.replace(/[._]/g, " "), kind: outcome === "denied" || outcome === "blocked" ? "blocked" : outcome === "success" ? "delivered" : "info" };
    }
  }
}

function OutcomeIcon({ kind }: { kind: "approved" | "blocked" | "delivered" | "expired" | "info" }) {
  if (kind === "approved") return <span className="outcome outcome-approved" aria-hidden="true"><Check /></span>;
  if (kind === "blocked") return <span className="outcome outcome-blocked" aria-hidden="true"><X /></span>;
  if (kind === "delivered") return <span className="outcome outcome-delivered" aria-hidden="true"><Check /></span>;
  if (kind === "expired") return <span className="outcome outcome-expired" aria-hidden="true"><Hourglass /></span>;
  return <span className="outcome outcome-info" aria-hidden="true"><ShieldOff /></span>;
}

export default function ActivityPage() {
  const { t, lang } = usePrefs();
  const [events, setEvents] = useState<AuditRow[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState<string | null>(null);
  const [nameMap, setNameMap] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const res = await fetch("/api/audit?limit=300");
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setEvents(data.events || []);
    } else {
      setError(data?.error?.message || "Could not load activity");
    }
  }, []);

  useEffect(() => {
    load();
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user?.id) setNameMap({ [d.user.id]: d.user.displayName || d.user.email || "You" });
      })
      .catch(() => undefined);
  }, [load]);

  const filtered = useMemo(() => {
    if (!events) return [];
    return events.filter((e) => {
      const kind = classify(e.action);
      if (filter === "all") return true;
      if (filter === "ai") return kind === "ai" && e.action !== "llm.request_blocked_secret";
      if (filter === "blocked") return e.action === "llm.request_blocked_secret" || e.policyDecision === "blocked" || e.policyDecision === "denied" || e.outcome === "denied" || e.outcome === "blocked" || e.action === "approval.rejected" || e.action === "approval.expired";
      if (filter === "changes") return e.action.startsWith("approval.") || e.action.startsWith("external.") || e.action.startsWith("task.") || e.action.startsWith("reminder.") || e.action.startsWith("account.") || e.action.startsWith("workspace.settings");
      return true;
    });
  }, [events, filter]);

  const grouped = useMemo(() => {
    const groups: { key: "today" | "yesterday" | "earlier"; rows: AuditRow[] }[] = [
      { key: "today", rows: [] },
      { key: "yesterday", rows: [] },
      { key: "earlier", rows: [] },
    ];
    for (const e of filtered) groups.find((g) => g.key === dayBucket(e.createdAt, lang))!.rows.push(e);
    return groups.filter((g) => g.rows.length > 0);
  }, [filtered, lang]);

  function exportCsv() {
    const header = "time,action,outcome,policy_decision,target_type,target_id\n";
    const rows = filtered
      .map((e) =>
        [e.createdAt, e.action, e.outcome, e.policyDecision, e.targetType || "", e.targetId || ""]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(","),
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cletus-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filterLabels: Record<Filter, string> = {
    all: t("activity.all"),
    ai: t("activity.sentToAi"),
    blocked: t("activity.blocked"),
    changes: t("activity.changes"),
  };

  const dayLabels: Record<string, string> = {
    today: lang === "es" ? "Hoy" : "Today",
    yesterday: lang === "es" ? "Ayer" : "Yesterday",
    earlier: lang === "es" ? "Anterior" : "Earlier",
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{t("activity.title")}</h1>
        <div className="page-head-meta">
          <button type="button" className="btn btn-sm" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download width={15} height={15} aria-hidden="true" /> {t("activity.export")}
          </button>
        </div>
      </div>

      <div className="pill-row" role="tablist" aria-label={t("activity.title")} style={{ marginBottom: 14 }}>
        {(Object.keys(filterLabels) as Filter[]).map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} className={`pill${filter === f ? " active" : ""}`} onClick={() => setFilter(f)}>
            {filterLabels[f]}
          </button>
        ))}
      </div>

      {error && <div className="banner banner-danger" role="alert">{error}</div>}

      {!events ? (
        <p className="muted">{t("common.loading")}</p>
      ) : filtered.length === 0 ? (
        <div className="card">
          <p style={{ fontWeight: 700, marginBottom: 4 }}>{lang === "es" ? "Aún no hay actividad" : "No activity yet"}</p>
          <p className="muted small" style={{ marginBottom: 0 }}>
            {lang === "es" ? "Lo que Cletus envía, bloquea o aprueba aparecerá aquí." : "What Cletus sends, blocks or you approve will appear here."}
          </p>
        </div>
      ) : (
        <div className="col" style={{ gap: 18 }}>
          {grouped.map((g) => (
            <section key={g.key}>
              <h2 className="section-title">{dayLabels[g.key]}</h2>
              <div className="card card-tight">
                {g.rows.map((e) => {
                  const d = describe(e.action, e.outcome, lang);
                  return (
                    <div key={e.id} className="activity-row">
                      <span className="activity-time" title={fmtDateTime(e.createdAt, lang)}>{fmtTime(e.createdAt, lang)}</span>
                      <OutcomeIcon kind={d.kind} />
                      <span className="activity-title">{d.title}</span>
                      {e.actorId && nameMap[e.actorId] ? <span className="activity-actor">{nameMap[e.actorId]}</span> : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <p className="tiny muted" style={{ marginTop: 16 }}>{t("activity.footnote")}</p>
    </div>
  );
}
