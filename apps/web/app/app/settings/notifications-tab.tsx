"use client";
import { uiLabel } from "@/lib/ui-labels";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BellRing, Volume2 } from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { playSample, vibrateFor, type AlertEvent, type AlertPrefsShape } from "@/lib/alerts";

interface Prefs {
  emailEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  briefingEnabled: boolean;
  alerts?: AlertPrefsShape;
}

interface NotificationRow {
  id: string;
  kind: string;
  title: string;
  body: string;
  status: string;
  scheduledFor: string;
  channel: string;
}

interface ReminderRow {
  id: string;
  title: string;
  dueAt?: string | null;
  recurrence?: string | null;
  priority?: string;
  kind?: string;
  status: string;
}

const EVENTS: Array<{ key: AlertEvent; urgent?: boolean; labelKey: "alerts.approvalNeeded" | "alerts.reminderDue" | "alerts.taskAttention" | "alerts.taskFinished" | "alerts.budget70"; sound: boolean; vibration: boolean }> = [
  { key: "approval_needed", urgent: true, labelKey: "alerts.approvalNeeded", sound: true, vibration: true },
  { key: "reminder_due", urgent: true, labelKey: "alerts.reminderDue", sound: true, vibration: true },
  { key: "task_attention", labelKey: "alerts.taskAttention", sound: true, vibration: true },
  { key: "task_finished", labelKey: "alerts.taskFinished", sound: true, vibration: false },
  { key: "budget_threshold", labelKey: "alerts.budget70", sound: false, vibration: false },
];

const DEFAULT_ALERTS: AlertPrefsShape = {
  soundEnabled: true,
  vibrationEnabled: true,
  volume: 0.6,
  urgentBreaksQuietHours: false,
  events: {
    approval_needed: { sound: true, vibration: true, banner: true },
    reminder_due: { sound: true, vibration: true, banner: true },
    task_attention: { sound: true, vibration: true, banner: true },
    task_finished: { sound: true, vibration: false, banner: true },
    budget_threshold: { sound: false, vibration: false, banner: true },
  },
};

export function NotificationsTab({ members }: { members: Array<{ userId: string; displayName: string | null }> }) {
  const { t, lang } = usePrefs();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [reminders, setReminders] = useState<ReminderRow[]>([]);
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [briefing, setBriefing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: "", dueAt: "", recurrence: "none", priority: "normal", assigneeId: "" });

  const load = useCallback(async () => {
    const [nRes, tRes] = await Promise.all([fetch("/api/notifications"), fetch("/api/tasks")]);
    const nData = await nRes.json().catch(() => ({}));
    if (nRes.ok) {
      setNotifications(nData.notifications || []);
      setPrefs({ ...nData.prefs, alerts: { ...DEFAULT_ALERTS, ...(nData.prefs?.alerts || {}), events: { ...DEFAULT_ALERTS.events, ...(nData.prefs?.alerts?.events || {}) } } });
    }
    const tData = await tRes.json().catch(() => ({}));
    if (tRes.ok) {
      setReminders((tData.tasks || []).filter((x: ReminderRow) => x.kind === "reminder" && x.status !== "cancelled" && x.status !== "completed"));
    }
    if (typeof Notification === "undefined") setPerm("unsupported");
    else setPerm(Notification.permission);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const alerts = prefs?.alerts || DEFAULT_ALERTS;

  async function savePrefs(patch: Partial<Prefs>) {
    const next: Prefs = { ...(prefs as Prefs), ...patch };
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
        alerts: next.alerts,
      }),
    });
  }

  function saveAlerts(patch: Partial<AlertPrefsShape>) {
    void savePrefs({ alerts: { ...alerts, ...patch } });
  }

  function toggleEvent(key: AlertEvent, field: "sound" | "vibration" | "banner", value: boolean) {
    const ev = { ...(alerts.events[key] || { sound: true, vibration: true, banner: true }), [field]: value };
    saveAlerts({ events: { ...alerts.events, [key]: ev } });
  }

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
    setNotice(lang === "es" ? "Recordatorio guardado." : "Reminder saved.");
    setForm({ title: "", dueAt: "", recurrence: "none", priority: "normal", assigneeId: "" });
    load();
  }

  async function removeReminder(id: string) {
    await fetch(`/api/tasks/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ cancel: true }) });
    load();
  }

  async function runTick() {
    setBusy(true);
    const res = await fetch("/api/reminders", { method: "PUT" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) {
      setNotice(
        lang === "es"
          ? `Scheduler: ${data.delivered} entregados, ${data.deferred} aplazados (horas silenciosas), ${data.recurringCreated} próximos creados.`
          : `Scheduler: ${data.delivered} delivered, ${data.deferred} deferred (quiet hours), ${data.recurringCreated} next occurrences created.`,
      );
    }
    load();
  }

  async function makeBriefing() {
    const res = await fetch("/api/notifications", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "briefing" }) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setBriefing(data.briefing.body);
      load();
    }
  }

  async function askPermission() {
    if (typeof Notification === "undefined") return;
    const p = await Notification.requestPermission().catch(() => "default" as NotificationPermission);
    setPerm(p);
  }

  const emailLabel = t("tasks.emailReminders");

  return (
    <div className="col" style={{ gap: 16 }}>
      <section className="card">
        <h3>{t("settings.notifTopTitle")}</h3>
        <p className="muted small">{t("settings.notifTopSub")}</p>
        <div className="setting-row">
          <div className="setting-main">
            <span className="setting-title">{t("settings.sound")}</span>
            <span className="setting-sub">{t("settings.volume")} {Math.round(alerts.volume * 100)}%</span>
          </div>
          <div className="setting-control">
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(alerts.volume * 100)}
              aria-label={t("settings.volume")}
              onChange={(e) => saveAlerts({ volume: Number(e.target.value) / 100 })}
              style={{ width: 130 }}
            />
            <button type="button" className="btn btn-sm" onClick={() => playSample("approval_needed", alerts.volume)}>
              <Volume2 width={14} height={14} aria-hidden="true" /> {t("settings.playSample")}
            </button>
            <Toggle checked={alerts.soundEnabled} onChange={(v) => saveAlerts({ soundEnabled: v })} label={t("settings.sound")} />
          </div>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <span className="setting-title">{t("settings.vibration")}</span>
            <span className="setting-sub">{lang === "es" ? "Solo en dispositivos compatibles" : "Only on devices that support it"}</span>
          </div>
          <div className="setting-control">
            <button type="button" className="btn btn-sm" onClick={() => vibrateFor("approval_needed")}>
              <BellRing width={14} height={14} aria-hidden="true" /> {t("settings.testVibration")}
            </button>
            <Toggle checked={alerts.vibrationEnabled} onChange={(v) => saveAlerts({ vibrationEnabled: v })} label={t("settings.vibration")} />
          </div>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <span className="setting-title">{t("settings.browserPermTitle")}</span>
            <span className="setting-sub">{t("settings.browserPermSub")}</span>
          </div>
          <div className="setting-control">
            {perm === "granted" ? (
              <span className="status status-ok">{t("settings.browserPermOn")}</span>
            ) : perm === "denied" ? (
              <span className="status status-danger">{t("settings.browserPermBlocked")}</span>
            ) : perm === "unsupported" ? (
              <span className="status status-muted">{lang === "es" ? "No disponible" : "Not available"}</span>
            ) : (
              <button type="button" className="btn btn-sm" onClick={askPermission}>{t("settings.browserPermBtn")}</button>
            )}
          </div>
        </div>
      </section>

      <section className="card">
        <h3>{t("settings.event")}</h3>
        <div className="alert-table" role="table" aria-label={t("settings.event")}>
          <div className="alert-row alert-head" role="row">
            <span role="columnheader">{t("settings.event")}</span>
            <span role="columnheader">{t("settings.sound")}</span>
            <span role="columnheader">{t("settings.vibration")}</span>
            <span role="columnheader">{t("settings.bannerCol")}</span>
          </div>
          {EVENTS.map((ev) => {
            const cur = alerts.events[ev.key] || { sound: ev.sound, vibration: ev.vibration, banner: true };
            return (
              <div key={ev.key} className="alert-row" role="row">
                <span role="cell" className="alert-event-name">
                  {t(ev.labelKey)}
                  {ev.urgent && <span className="tag-urgent">{t("settings.urgentTag")}</span>}
                </span>
                <span role="cell">
                  {ev.sound ? (
                    <Toggle checked={cur.sound} onChange={(v) => toggleEvent(ev.key, "sound", v)} label={`${t(ev.labelKey)} — ${t("settings.sound")}`} />
                  ) : (
                    <span className="tiny muted">{lang === "es" ? "Desactivado" : "Off"}</span>
                  )}
                </span>
                <span role="cell">
                  {ev.vibration ? (
                    <Toggle checked={cur.vibration} onChange={(v) => toggleEvent(ev.key, "vibration", v)} label={`${t(ev.labelKey)} — ${t("settings.vibration")}`} />
                  ) : (
                    <span className="tiny muted">{lang === "es" ? "Desactivado" : "Off"}</span>
                  )}
                </span>
                <span role="cell">
                  <Toggle checked={cur.banner} onChange={(v) => toggleEvent(ev.key, "banner", v)} label={`${t(ev.labelKey)} — ${t("settings.bannerCol")}`} />
                </span>
              </div>
            );
          })}
        </div>
        <p className="tiny muted" style={{ marginBottom: 0 }}>
          {lang === "es"
            ? "Los sonidos duran menos de 2 segundos y solo suena uno cada 30 segundos. Cuando Cletus está en primer plano, no hay sonido ni vibración: basta el aviso."
            : "Sounds last under 2 seconds and at most one plays every 30 seconds. When Cletus is the front window there is no sound or vibration — the banner is enough."}
        </p>
      </section>

      <section className="card">
        <h3>{t("settings.quietHoursTitle")}</h3>
        <p className="muted small">{t("settings.quietHoursSub")}</p>
        <div className="row" style={{ alignItems: "flex-end", gap: 10, flexWrap: "wrap" }}>
          <div className="field" style={{ width: 120, marginBottom: 0 }}>
            <label htmlFor="qh-start">{lang === "es" ? "Desde" : "From"}</label>
            <input id="qh-start" type="time" value={prefs?.quietHoursStart || ""} onChange={(e) => savePrefs({ quietHoursStart: e.target.value || null })} />
          </div>
          <div className="field" style={{ width: 120, marginBottom: 0 }}>
            <label htmlFor="qh-end">{lang === "es" ? "Hasta" : "To"}</label>
            <input id="qh-end" type="time" value={prefs?.quietHoursEnd || ""} onChange={(e) => savePrefs({ quietHoursEnd: e.target.value || null })} />
          </div>
        </div>
        <label className="check-line" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={alerts.urgentBreaksQuietHours} onChange={(e) => saveAlerts({ urgentBreaksQuietHours: e.target.checked })} />
          <span>{t("settings.quietBreaks")}</span>
        </label>
      </section>

      <section className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>{t("tasks.reminders")}</h3>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={runTick} disabled={busy}>{t("tasks.schedulerTick")}</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={makeBriefing}>{t("tasks.briefing")}</button>
          </div>
        </div>
        {error && <div className="banner banner-danger" style={{ marginBottom: 10 }}>{error}</div>}
        {notice && <div className="banner banner-ok" style={{ marginBottom: 10 }}>{notice}</div>}
        {briefing && <div className="banner banner-info" style={{ marginBottom: 10, whiteSpace: "pre-wrap" }}><strong>{t("tasks.briefing")}</strong>{"\n"}{briefing}</div>}
        <form onSubmit={addReminder}>
          <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
            <div className="field grow" style={{ minWidth: 160 }}><label htmlFor="r-title">{t("tasks.titleLabel")}</label><input id="r-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div>
            <div className="field" style={{ width: 200 }}><label htmlFor="r-due">{t("tasks.dueLabel")}</label><input id="r-due" type="datetime-local" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} /></div>
            <div className="field" style={{ width: 120 }}>
              <label htmlFor="r-rec">{t("tasks.repeatsLabel")}</label>
              <select id="r-rec" value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value })}>
                <option value="none">{lang === "es" ? "Una vez" : "Once"}</option>
                <option value="daily">{lang === "es" ? "Diario" : "Daily"}</option>
                <option value="weekly">{lang === "es" ? "Semanal" : "Weekly"}</option>
                <option value="monthly">{lang === "es" ? "Mensual" : "Monthly"}</option>
              </select>
            </div>
            {members.length > 1 && (
              <div className="field" style={{ width: 150 }}>
                <label htmlFor="r-assign">{lang === "es" ? "Delegar en" : "Delegate to"}</label>
                <select id="r-assign" value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
                  <option value="">{lang === "es" ? "Yo" : "Me"}</option>
                  {members.map((m) => <option key={m.userId} value={m.userId}>{m.displayName || m.userId.slice(-6)}</option>)}
                </select>
              </div>
            )}
            <button className="btn btn-primary" disabled={busy}>{t("common.save")}</button>
          </div>
        </form>
        {reminders.length > 0 && (
          <div className="card card-tight" style={{ marginTop: 12 }}>
            {reminders.map((r) => (
              <div key={r.id} className="task-row">
                <span className="task-text">{r.title}</span>
                <span className="task-due">
                  {r.dueAt ? new Date(r.dueAt).toLocaleString(lang === "es" ? "es-ES" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}
                  {r.recurrence && r.recurrence !== "none" ? ` · ${uiLabel(r.recurrence, lang)}` : ""}
                </span>
                <button type="button" className="btn-link danger-link" onClick={() => removeReminder(r.id)}>{t("common.cancel")}</button>
              </div>
            ))}
          </div>
        )}
        <label className="check-line" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={Boolean(prefs?.emailEnabled)} onChange={(e) => savePrefs({ emailEnabled: e.target.checked })} />
          <span>{emailLabel}</span>
        </label>
        <label className="check-line" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={Boolean(prefs?.briefingEnabled)} onChange={(e) => savePrefs({ briefingEnabled: e.target.checked })} />
          <span>{t("tasks.briefing")}</span>
        </label>
      </section>

      <section className="card">
        <h3>{lang === "es" ? "Notificaciones recientes" : "Recent notifications"}</h3>
        {notifications.length === 0 ? (
          <p className="muted small" style={{ marginBottom: 0 }}>{lang === "es" ? "Aún no hay notificaciones." : "No notifications yet."}</p>
        ) : (
          <div>
            {notifications.slice(0, 12).map((n) => (
              <div key={n.id} className="activity-row">
                <span className="activity-time">{new Date(n.scheduledFor).toLocaleDateString(lang === "es" ? "es-ES" : "en-GB", { day: "numeric", month: "short" })}</span>
                <span className="activity-title"><strong>{n.title}</strong> <span className="muted">{n.body}</span></span>
                <span className={`status ${n.status === "delivered" ? "status-ok" : n.status === "pending" ? "status-warn" : "status-muted"}`}>{uiLabel(n.status, lang)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch${checked ? " on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}
