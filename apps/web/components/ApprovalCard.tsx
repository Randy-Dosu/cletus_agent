"use client";
import { useState } from "react";
import { usePrefs } from "@/components/Prefs";
import { approvalRetention, approvalWhat, minutesUntil } from "@/lib/format";

export interface PendingApprovalView {
  id: string;
  purpose: string;
  provider: string | null;
  model: string | null;
  expiresAt: string;
  dataSummary: {
    classification: string;
    categories: string[];
    sourceItems: string[];
    minimizedPreview: string;
    preview?: string;
    redactions?: number;
  };
}

export function yesNoKey(a: PendingApprovalView): string {
  return `${a.purpose}|${a.provider}|${a.model}`;
}

function titleFor(a: PendingApprovalView, lang: "en" | "es"): string {
  const p = a.purpose || "";
  if (p === "chat.reply") return lang === "es" ? "¿Enviar este texto privado al proveedor de IA?" : "Send this private text to the AI provider?";
  if (p.startsWith("task")) return lang === "es" ? "¿Enviar texto de la tarea al proveedor de IA?" : "Send task text to the AI provider?";
  if (p.startsWith("file")) return lang === "es" ? "¿Enviar contenido del archivo al proveedor de IA?" : "Send file content to the AI provider?";
  if (p === "external.calendar.create_event") return lang === "es" ? "¿Crear este evento en el calendario?" : "Create this calendar event?";
  if (p === "external.gmail.send_message") return lang === "es" ? "¿Enviar este correo?" : "Send this email?";
  if (p === "external.github.create_issue") return lang === "es" ? "¿Crear esta incidencia en GitHub?" : "Create this GitHub issue?";
  if (p === "external.github.create_comment") return lang === "es" ? "¿Publicar este comentario en GitHub?" : "Post this GitHub comment?";
  return lang === "es" ? "¿Enviar esta solicitud privada al proveedor de IA?" : "Send this private request to the AI provider?";
}

function toLine(a: PendingApprovalView, lang: "en" | "es"): string {
  const p = (a.provider || "provider").toLowerCase();
  if (a.purpose.startsWith("external.")) {
    const names: Record<string, string> = { calendar: "Google Calendar", gmail: "Gmail", github: "GitHub" };
    const connector = p === "calendar" ? "Google Calendar" : p === "gmail" ? "Gmail" : p === "github" ? "GitHub" : names[p] || p;
    return lang === "es" ? `Para: ${connector} · solo esta acción` : `To: ${connector} · this action only`;
  }
  const provider = p === "offline" ? (lang === "es" ? "modelo de demostración sin conexión" : "offline demo model") : p.charAt(0).toUpperCase() + p.slice(1);
  const name = a.model ? `${provider} (${a.model})` : provider;
  return lang === "es" ? `Para: ${name} · solo para esta solicitud` : `To: ${name} · for this request only`;
}

function expiryLabel(min: number, lang: "en" | "es"): string {
  if (min <= 0) return lang === "es" ? "Caducada" : "Expired";
  return lang === "es" ? `Caduca en ${min} ${min === 1 ? "minuto" : "minutos"}` : `Expires in ${min} ${min === 1 ? "minute" : "minutes"}`;
}

/**
 * Inline amber approval card for Chat (design spec p.11): one decision, one main action.
 * Approve = "Send once" (primary), refuse = "Do not send". "See exact text" reveals the exact
 * minimised text that would leave. No approve-all control anywhere.
 */
export function ApprovalCard({
  approval,
  busy,
  onSend,
  onDecline,
  error,
}: {
  approval: PendingApprovalView;
  busy?: boolean;
  onSend: () => void;
  onDecline: () => void;
  error?: string | null;
}) {
  const { t, lang } = usePrefs();
  const [showExact, setShowExact] = useState(false);
  const min = minutesUntil(approval.expiresAt);
  const what = approvalWhat({ purpose: approval.purpose, dataSummary: approval.dataSummary }, lang);
  return (
    <section className="approval-card" aria-label={t("approvals.approvalNeeded")}>
      <h3>{titleFor(approval, lang)}</h3>
      <p className="approval-line">{toLine(approval, lang)}</p>
      <p className="approval-line">{t("chat.whatLine", { what })}</p>
      <p className="approval-line-muted">
        {t("chat.retentionLine", { retention: approvalRetention(approval.provider, approval.purpose, lang), minutes: min })}
      </p>
      {error && <div className="banner banner-danger" role="alert" style={{ marginTop: 10 }}>{error}</div>}
      {showExact && (
        <div className="approval-quote" aria-label={t("approvals.exactTitle")}>
          {approval.dataSummary.minimizedPreview || "—"}
        </div>
      )}
      <div className="approval-actions">
        <button type="button" className="btn btn-primary" onClick={onSend} disabled={busy}>
          {busy ? t("common.working") : t("chat.sendOnce")}
        </button>
        <button type="button" className="btn" onClick={onDecline} disabled={busy}>
          {t("chat.doNotSend")}
        </button>
        <button type="button" className="btn-link" onClick={() => setShowExact((s) => !s)} aria-expanded={showExact}>
          {t("chat.seeExactText")}
        </button>
      </div>
    </section>
  );
}

export { titleFor as approvalCardTitle, toLine as approvalToLine, expiryLabel };
