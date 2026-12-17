"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Clock, Hourglass, ShieldCheck, X } from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { approvalRetention, approvalTitle, approvalWhat, minutesUntil } from "@/lib/format";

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
  dataSummary: { classification: string; categories: string[]; sourceItems: string[]; preview: string; minimizedPreview: string; redactions?: number; uncertainty?: string | null };
  taskId?: string | null;
  conversationId?: string | null;
}

function expiryText(a: ApprovalRow, lang: "en" | "es"): string {
  const min = minutesUntil(a.expiresAt);
  if (min <= 0) return lang === "es" ? "Caducada" : "Expired";
  if (min === 1) return lang === "es" ? "Caduca en 1 minuto" : "Expires in 1 minute";
  return lang === "es" ? `Caduca en ${min} minutos` : `Expires in ${min} minutes`;
}

export default function ApprovalsPage() {
  const { t, lang, announce } = usePrefs();
  const [approvals, setApprovals] = useState<ApprovalRow[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const detailRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/approvals");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || "Could not load approvals");
      setApprovals(data.approvals || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load approvals");
    }
  }, []);

  useEffect(() => {
    load();
    const poll = setInterval(load, 15_000);
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [load]);

  const pending = useMemo(
    () =>
      (approvals || [])
        .filter((a) => a.status === "pending")
        .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt)),
    [approvals],
  );
  const history = useMemo(() => (approvals || []).filter((a) => a.status !== "pending").slice(0, 20), [approvals]);

  // Keep a sensible selection: the first pending item (sorted by expiry) unless the user picked another.
  useEffect(() => {
    if (pending.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !pending.some((p) => p.id === selectedId)) setSelectedId(pending[0].id);
  }, [pending, selectedId]);

  const selected = pending.find((p) => p.id === selectedId) || null;

  async function decide(a: ApprovalRow, action: "approve" | "reject") {
    setBusy(true);
    setError(null);
    setResult(null);
    const res = await fetch(`/api/approvals/${a.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, expectedHash: a.actionHash }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data?.error?.code;
      setError(
        res.status === 410 || code === "approval_expired"
          ? lang === "es" ? "Esta solicitud caducó. No se envió nada." : "This request expired. Nothing was sent."
          : data?.error?.message || "Decision failed",
      );
      setBusy(false);
      load();
      return;
    }
    if (action === "approve") {
      const exec = await fetch(`/api/approvals/${a.id}/execute`, { method: "POST" });
      const execData = await exec.json().catch(() => ({}));
      if (exec.ok) {
        setResult(lang === "es" ? "Enviado. La respuesta está en Chat." : t("approvals.sent"));
        announce(t("approvals.sent"));
      } else {
        setError(execData?.error?.message || "Execution failed");
      }
    } else {
      setResult(t("approvals.notSent"));
      announce(t("approvals.notSent"));
    }
    setBusy(false);
    load();
  }

  return (
    <div className="page approvals-page">
      <div className="page-head">
        <div>
          <div className="phase">{lang === "es" ? "TU CONTROL" : "YOUR CONTROL"}</div>
          <h1 className="page-title">{t("approvals.title")}</h1>
          <p className="page-sub">{lang === "es" ? "Revisa las acciones que necesitan tu confirmación." : "Review actions that need your confirmation."}</p>
        </div>
        <div className="page-head-meta">
          <span>{t("approvals.sortedByExpiry")}</span>
          <button type="button" className="btn btn-sm" onClick={load}>{t("common.refresh")}</button>
        </div>
      </div>

      {error && <div className="banner banner-danger" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
      {result && <div className="banner banner-ok" role="status" style={{ marginBottom: 12 }}>{result}</div>}

      {!approvals ? (
        <p className="muted">{t("common.loading")}</p>
      ) : pending.length === 0 ? (
        <div className="card approvals-empty">
          <span className="approvals-empty-icon"><ShieldCheck aria-hidden="true" /></span>
          <div>
            <h2>{t("approvals.noneWaiting")}</h2>
            <p className="muted small">{lang === "es"
              ? "Las acciones externas que necesiten tu confirmación aparecerán aquí."
              : "External actions that need your confirmation will appear here."}</p>
          </div>
        </div>
      ) : (
        <div className="approvals-grid">
          <div className="approvals-queue">
            <div className="approvals-queue-heading"><h2>{lang === "es" ? "Pendientes" : "Waiting for you"}</h2><span>{pending.length}</span></div>
            <div className="approval-list" aria-label={t("approvals.title")}>
              {pending.map((a) => {
                const isSel = a.id === selectedId;
                const expired = Date.parse(a.expiresAt) <= now;
                return (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={isSel}
                    className={`approval-item${isSel ? " selected" : ""}`}
                    onClick={() => { setSelectedId(a.id); setResult(null); setError(null); detailRef.current?.focus(); }}
                  >
                    <div className="approval-item-title">{approvalTitle(a, lang)}</div>
                    <div className="approval-item-sub">
                      {expired ? t("approvals.expired") : expiryText(a, lang)}
                      {pending.length > 1 ? ` · ${pending.length} ${lang === "es" ? "en espera" : "waiting"}` : ""}
                    </div>
                  </button>
                );
              })}
            </div>
            {pending.length === 1 && <p className="tiny muted" style={{ marginTop: 10 }}>{t("approvals.noOthers")}</p>}
          </div>

          <div tabIndex={-1} ref={detailRef} style={{ outline: "none" }}>
            {selected ? (
              <section className="approval-detail-panel" aria-label={t("approvals.exactTitle")}>
                <h2>{lang === "es" ? "Vista previa de la solicitud" : "Request preview"}</h2>
                <p className="tiny muted">{lang === "es" ? "Vista previa resumida; parte de la información personal puede estar ocultada." : "Summarized preview; some personal information may be redacted."}</p>
                <div className="approval-quote" aria-label={lang === "es" ? "Vista previa de la solicitud" : "Request preview"}>
                  {selected.dataSummary.minimizedPreview || "—"}
                </div>
                <dl className="approval-rows">
                  <dt>{t("approvals.why")}</dt>
                  <dd>{approvalTitle(selected, lang)}</dd>
                  <dt>{t("approvals.to")}</dt>
                  <dd>
                    {selected.purpose.startsWith("external.")
                      ? selected.provider === "gmail" ? "Gmail" : selected.provider === "calendar" ? "Google Calendar" : selected.provider === "github" ? "GitHub" : selected.provider
                      : `${selected.provider === "offline" ? (lang === "es" ? "Modelo de demostración sin conexión" : "Offline demo model") : (selected.provider || "provider").replace(/^./, (c) => c.toUpperCase())}`}
                  </dd>
                  <dt>{t("approvals.data")}</dt>
                  <dd>{approvalWhat(selected, lang)}</dd>
                  <dt>{t("approvals.retention")}</dt>
                  <dd>{approvalRetention(selected.provider, selected.purpose, lang)}</dd>
                </dl>
                {selected.dataSummary.uncertainty && (
                  <p className="tiny muted" style={{ marginTop: 6 }}>{selected.dataSummary.uncertainty}</p>
                )}
                <div className="approval-actions">
                  <button type="button" className="btn btn-primary" disabled={busy || Date.parse(selected.expiresAt) <= now} onClick={() => decide(selected, "approve")}>
                    {busy ? t("common.working") : t("chat.sendOnce")}
                  </button>
                  <button type="button" className="btn" disabled={busy || Date.parse(selected.expiresAt) <= now} onClick={() => decide(selected, "reject")}>
                    {t("chat.doNotSend")}
                  </button>
                </div>
                {selected.conversationId && (
                  <p className="tiny" style={{ marginTop: 10, marginBottom: 0 }}>
                    <Link href="/app/assistant">{lang === "es" ? "Abrir la conversación" : "Open the conversation"}</Link>
                  </p>
                )}
                {selected.taskId && (
                  <p className="tiny" style={{ marginTop: 6, marginBottom: 0 }}>
                    <Link href="/app/tasks">{lang === "es" ? "Abrir la tarea" : "Open the task"}</Link>
                  </p>
                )}
              </section>
            ) : (
              <p className="muted small">{t("approvals.selectOne")}</p>
            )}
          </div>
        </div>
      )}

      {approvals && approvals.length > 0 && (
        <section className="approvals-history">
          <h2 className="section-title">{t("approvals.history")}</h2>
          <div className="card card-tight">
            {history.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>{lang === "es" ? "Aún no hay decisiones anteriores." : "No earlier decisions yet."}</p>
            ) : (
              <div>
                {history.map((a) => {
                  const approved = a.status === "approved" || a.status === "consumed";
                  const expired = a.status === "expired" || a.status === "invalidated";
                  return (
                    <div key={a.id} className="activity-row">
                      <span className="activity-time">{new Date(a.createdAt).toLocaleDateString(lang === "es" ? "es-ES" : "en-GB", { day: "numeric", month: "short" })}</span>
                      <span className="activity-title">{approvalTitle(a, lang)}</span>
                      <span className={`activity-outcome status ${approved ? "status-ok" : expired ? "status-warn" : "status-danger"}`}>
                        {approved ? <Check aria-hidden="true" /> : expired ? <Hourglass aria-hidden="true" /> : <X aria-hidden="true" />}
                        {approved ? t("approvals.decidedApproved") : expired ? t("approvals.decidedExpired") : t("approvals.decidedRejected")}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      <p className="tiny muted" style={{ marginTop: 12 }}>
        <Clock width={13} height={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 4 }} />
        {lang === "es"
          ? "Cada decisión se aplica a esta solicitud exacta. Si algo cambia, se vuelve a preguntar."
          : "Each decision applies to this exact request only. If anything changes, Cletus asks again."}
      </p>
    </div>
  );
}
