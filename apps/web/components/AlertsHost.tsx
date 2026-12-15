"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { playAlertSound, shouldPlaySound, vibrateFor, shouldVibrate, type AlertEvent, type AlertPrefsShape } from "@/lib/alerts";
import { minutesUntil } from "@/lib/format";

interface PendingApproval {
  id: string;
  purpose: string;
  expiresAt: string;
}

interface PrefsResponse {
  prefs?: {
    quietHoursStart: string | null;
    quietHoursEnd: string | null;
    alerts?: AlertPrefsShape;
  };
}

function seenKey() {
  return "cletus.seenApprovals";
}

function readSeen(): string[] {
  try {
    const raw = sessionStorage.getItem(seenKey());
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function writeSeen(ids: string[]) {
  try {
    sessionStorage.setItem(seenKey(), JSON.stringify(ids.slice(-100)));
  } catch {
    /* ignore */
  }
}

/**
 * Alert host for the signed-in app (design spec p.28-33):
 * - top-right banner for approvals with Review / Later
 * - sound + vibration via the user's alert preferences, quiet hours and focus rules
 * - tab-title count and browser notification (permission requested when the first approval appears)
 * - extra approvals merge into "N things need you"
 */
export function AlertsHost({ pendingApprovals }: { pendingApprovals: number }) {
  const { t, lang, announce } = usePrefs();
  const router = useRouter();
  const [pending, setPending] = useState<PendingApproval[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [prefs, setPrefs] = useState<PrefsResponse["prefs"] | null>(null);
  const [budgetBanner, setBudgetBanner] = useState<"70" | "100" | null>(null);
  const knownIds = useRef<Set<string>>(new Set());
  const firstLoad = useRef(true);
  const askedPermission = useRef(false);

  const load = useCallback(async () => {
    try {
      const [aRes, nRes] = await Promise.all([fetch("/api/approvals?status=pending"), fetch("/api/notifications")]);
      if (aRes.ok) {
        const data = await aRes.json();
        const rows: PendingApproval[] = (data.approvals || []).map((a: PendingApproval) => ({ id: a.id, purpose: a.purpose, expiresAt: a.expiresAt }));
        setPending(rows);
        handleNewApprovals(rows);
      }
      if (nRes.ok) {
        const data: PrefsResponse = await nRes.json().catch(() => ({}));
        if (data.prefs) setPrefs(data.prefs);
      }
    } catch {
      /* offline — try again on next poll */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleNewApprovals(rows: PendingApproval[]) {
    const fresh = rows.filter((r) => !knownIds.current.has(r.id));
    if (firstLoad.current) {
      // Do not chime for approvals that were already waiting when the page opened.
      rows.forEach((r) => knownIds.current.add(r.id));
      firstLoad.current = false;
      if (rows.length > 0) ensureNotificationPermission(rows.length);
      return;
    }
    if (fresh.length === 0) return;
    fresh.forEach((r) => knownIds.current.add(r.id));
    ensureNotificationPermission(fresh.length);
    const quietStart = prefs?.quietHoursStart ?? "22:00";
    const quietEnd = prefs?.quietHoursEnd ?? "07:00";
    const opts = { quietStart, quietEnd, urgent: true };
    if (shouldPlaySound("approval_needed", prefs?.alerts, opts)) playAlertSound("approval_needed", prefs?.alerts?.volume ?? 0.6);
    if (shouldVibrate("approval_needed", prefs?.alerts, opts)) vibrateFor("approval_needed");
    const bannerOn = prefs?.alerts?.events?.approval_needed?.banner !== false;
    if (bannerOn) {
      const body = fresh.length > 1 ? t("alerts.thingsNeedYou", { n: pending.length || fresh.length }) : t("approvals.waitingForYou");
      announce(body);
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        try {
          new Notification(t("alerts.approvalNeeded"), { body, tag: "cletus-approval" });
        } catch {
          /* some browsers require a service worker; the banner still shows */
        }
      }
    }
  }

  function ensureNotificationPermission(count: number) {
    if (askedPermission.current || typeof Notification === "undefined") return;
    askedPermission.current = true;
    if (Notification.permission === "default" && count > 0) {
      // Asked when the first approval or reminder is created, with a one-line reason — never at sign-in.
      Notification.requestPermission().then((perm) => {
        if (perm === "granted" && pending.length > 0) {
          try {
            new Notification(t("alerts.approvalNeeded"), { body: t("approvals.waitingForYou"), tag: "cletus-approval" });
          } catch {
            /* ignore */
          }
        }
      }).catch(() => undefined);
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 20_000);
    return () => clearInterval(timer);
  }, [load]);

  // Keep known ids in sync when the server-rendered count drops to zero.
  useEffect(() => {
    if (pendingApprovals === 0) knownIds.current.clear();
  }, [pendingApprovals]);

  // Tab title count (e.g. "(1) Cletus — Approvals").
  const waiting = pending.filter((p) => !dismissed.includes(p.id));
  useEffect(() => {
    const base = "Cletus";
    document.title = pending.length > 0 ? `(${pending.length}) ${base} — ${t("approvals.title")}` : base;
  }, [pending.length, t]);

  // Budget banner at 70% and 100% (banner only, no sound) — once per session per threshold.
  useEffect(() => {
    if (pendingApprovals < 0) return;
    let spent = 0;
    fetch("/api/admin/ops")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const util = d?.snapshot?.spend?.utilisationPct;
        if (typeof util !== "number") return;
        if (util >= 100) showBudget("100");
        else if (util >= 70) showBudget("70");
      })
      .catch(() => undefined);
    void spent;
    function showBudget(level: "70" | "100") {
      try {
        const key = `cletus.budgetBanner.${level}`;
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
      } catch {
        /* ignore */
      }
      setBudgetBanner(level);
    }
  }, [pendingApprovals]);

  const visible = waiting.slice(0, 1)[0];
  if (!visible && !budgetBanner) return null;

  return (
    <div className="alert-banner" role="region" aria-label={lang === "es" ? "Alertas" : "Alerts"}>
      {visible ? (
        <>
          <div className="alert-banner-head">
            <span className="alert-banner-title">{t("approvals.approvalNeeded")}</span>
            <span className="alert-banner-when">{lang === "es" ? "ahora" : "now"}</span>
          </div>
          <p className="alert-banner-body">
            {waiting.length > 1 ? t("alerts.thingsNeedYou", { n: waiting.length }) : t("approvals.waitingForYou")}
            <span className="muted"> · {t("approvals.expiresIn", { min: minutesUntil(visible.expiresAt) })}</span>
          </p>
          <div className="alert-banner-actions">
            <Link href="/app/approvals" className="btn btn-primary btn-sm" onClick={() => setDismissed((d) => [...d, visible.id])}>
              {t("approvals.review")}
            </Link>
            <button type="button" className="btn btn-sm" onClick={() => { setDismissed((d) => [...d, visible.id]); router.refresh(); }}>
              {t("common.later")}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="alert-banner-head">
            <span className="alert-banner-title">{budgetBanner === "100" ? t("alerts.budget100") : t("alerts.budget70")}</span>
            <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => setBudgetBanner(null)} aria-label={t("common.close")}>
              <X aria-hidden="true" />
            </button>
          </div>
          <p className="alert-banner-body">
            {budgetBanner === "100" ? t("chat.budgetReachedBody") : lang === "es" ? "Revisa el uso en Ajustes → Presupuesto." : "Review usage in Settings → Budget."}
          </p>
          <div className="alert-banner-actions">
            <Link href="/app/settings?tab=budget" className="btn btn-sm" onClick={() => setBudgetBanner(null)}>{t("chat.viewUsage")}</Link>
          </div>
        </>
      )}
    </div>
  );
}

export type { AlertEvent };
