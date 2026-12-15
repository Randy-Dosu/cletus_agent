"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, Eye, Square } from "lucide-react";
import { usePrefs } from "@/components/Prefs";

const FIRST_RUN_KEY = "cletus.firstRunDone";

function FirstRunCards({ onDone }: { onDone: () => void }) {
  const { t } = usePrefs();
  const [step, setStep] = useState(1);
  const total = 3;
  const icons = [Eye, Bell, Square];
  const Icon = icons[step - 1];
  function finish() {
    try {
      window.localStorage.setItem(FIRST_RUN_KEY, new Date().toISOString());
    } catch {
      /* ignore */
    }
    onDone();
  }
  return (
    <section className="card first-run" aria-live="polite" style={{ marginBottom: 20 }}>
      <div className="row between" style={{ marginBottom: 10 }}>
        <span className="phase" style={{ margin: 0 }}>{t("firstRun.step", { n: step })}</span>
        <button type="button" className="btn-link tiny" onClick={finish}>{t("common.skip")}</button>
      </div>
      <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
        <span className="first-run-icon" aria-hidden="true"><Icon /></span>
        <div>
          <h2 style={{ margin: "0 0 4px", fontSize: 18 }}>{t(`firstRun.${step}.title` as "firstRun.1.title")}</h2>
          <p className="muted small" style={{ marginBottom: 14 }}>{t(`firstRun.${step}.body` as "firstRun.1.body")}</p>
        </div>
      </div>
      <div className="row between">
        <div className="row" style={{ gap: 6 }} aria-hidden="true">
          {[1, 2, 3].map((n) => <span key={n} className={`dot${n === step ? " dot-active" : ""}`} />)}
        </div>
        <div className="row" style={{ gap: 8 }}>
          {step > 1 && <button type="button" className="btn btn-sm" onClick={() => setStep(step - 1)}>{t("common.back")}</button>}
          {step < total ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setStep(step + 1)}>{t("common.next")}</button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={finish}>{t("common.done")}</button>
          )}
        </div>
      </div>
    </section>
  );
}

export default function AppHome() {
  const { t, lang } = usePrefs();
  const [me, setMe] = useState<{ user: { displayName: string; role: string; mfaEnabled: boolean }; workspace: { name: string } | null } | null>(null);
  const [pending, setPending] = useState(0);
  const [showFirstRun, setShowFirstRun] = useState(false);

  const load = useCallback(async () => {
    const [m, a] = await Promise.all([fetch("/api/me").then((r) => (r.ok ? r.json() : null)), fetch("/api/approvals?status=pending").then((r) => (r.ok ? r.json() : null))]);
    if (m?.user) setMe(m);
    if (a?.approvals) setPending(a.approvals.length);
  }, []);

  useEffect(() => {
    load();
    try {
      if (!window.localStorage.getItem(FIRST_RUN_KEY)) setShowFirstRun(true);
    } catch {
      /* ignore */
    }
  }, [load]);

  const quick = [
    { title: lang === "es" ? "Chat" : "Chat", body: lang === "es" ? "Pregunta o da una tarea a Cletus." : "Ask a question or give Cletus a task.", href: "/app/assistant" },
    { title: t("nav.approvals"), body: pending > 0 ? (lang === "es" ? `${pending} esperando tu decisión.` : `${pending} waiting for your decision.`) : (lang === "es" ? "Nada esperando." : "Nothing waiting."), href: "/app/approvals" },
    { title: t("nav.tasks"), body: lang === "es" ? "Lo que quieres hacer, esta semana y más tarde." : "What you want to do, this week and later.", href: "/app/tasks" },
    { title: t("nav.activity"), body: lang === "es" ? "Qué salió, qué se bloqueó y qué aprobaste." : "What left, what was blocked and what you approved.", href: "/app/activity" },
    { title: t("nav.files"), body: lang === "es" ? "Sube documentos y pregunta sobre ellos." : "Upload documents and ask about them.", href: "/app/files" },
    { title: t("nav.settings"), body: lang === "es" ? "Privacidad, presupuesto, notificaciones y voz." : "Privacy, budget, notifications and voice.", href: "/app/settings" },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{me ? (lang === "es" ? `Hola, ${me.user.displayName}` : `Hello, ${me.user.displayName}`) : "Cletus"}</h1>
        <div className="page-head-meta">
          <Link href="/app/assistant" className="btn btn-primary btn-sm">{lang === "es" ? "Abrir chat" : "Open Chat"}</Link>
        </div>
      </div>

      {showFirstRun && <FirstRunCards onDone={() => setShowFirstRun(false)} />}

      {me && !me.user.mfaEnabled && (
        <div className="banner banner-warn" style={{ marginBottom: 16 }}>
          <div className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
            <span>{lang === "es" ? "La autenticación en dos pasos no está activada." : "Two-factor authentication is not on yet."}</span>
            <Link href="/app/settings?tab=account" className="btn btn-sm">{lang === "es" ? "Configurar" : "Set up"}</Link>
          </div>
        </div>
      )}

      <div className="grid grid-2">
        {quick.map((c) => (
          <Link key={c.href} href={c.href} className="card home-card">
            <h3 style={{ marginBottom: 4 }}>{c.title}</h3>
            <p className="muted small mb-0">{c.body}</p>
          </Link>
        ))}
      </div>

      <p className="tiny muted" style={{ marginTop: 18 }}>
        <CheckCheck width={13} height={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 4 }} />
        {lang === "es" ? "La voz y el micrófono están en Chat (dictado) y en Ajustes → Voz." : "Voice and the microphone are in Chat (dictation) and Settings → Voice."}
      </p>
    </div>
  );
}
