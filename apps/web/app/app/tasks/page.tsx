"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bell, Check, Clock, Plus, RotateCcw } from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { endOfLocalWeek, fmtDateTime, fmtTime, startOfLocalDay } from "@/lib/format";

interface TaskRow {
  id: string;
  title: string;
  goal: string;
  status: string;
  kind?: string;
  dueAt?: string | null;
  completedAt?: string | null;
  priority?: string;
  createdAt: string;
  updatedAt?: string;
  conversationId?: string | null;
}

type Group = "today" | "week" | "later";

function groupFor(t: TaskRow, now: Date): Group {
  if (!t.dueAt) return "later";
  const due = Date.parse(t.dueAt);
  if (due < endOfLocalWeek(now)) {
    return due < startOfLocalDay(now) + 86400_000 ? "today" : "week";
  }
  return "later";
}

export default function TasksPage() {
  const { t, lang, announce } = usePrefs();
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [tab, setTab] = useState<"open" | "done">("open");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ task: TaskRow; prev: Pick<TaskRow, "status" | "completedAt"> } | null>(null);
  const [quiet, setQuiet] = useState<{ start: string | null; end: string | null } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const now = useMemo(() => new Date(), [tasks]);

  const load = useCallback(async () => {
    const res = await fetch("/api/tasks");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setTasks(data.tasks || []);
    else setError(data?.error?.message || "Could not load tasks");
  }, []);

  useEffect(() => {
    load();
    fetch("/api/notifications")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.prefs) setQuiet({ start: d.prefs.quietHoursStart ?? null, end: d.prefs.quietHoursEnd ?? null });
      })
      .catch(() => undefined);
  }, [load]);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(timer);
  }, [undo]);

  const open = useMemo(() => (tasks || []).filter((x) => x.status !== "completed" && x.status !== "cancelled"), [tasks]);
  const done = useMemo(
    () =>
      (tasks || [])
        .filter((x) => x.status === "completed")
        .sort((a, b) => Date.parse(b.completedAt || b.updatedAt || b.createdAt) - Date.parse(a.completedAt || a.updatedAt || a.createdAt)),
    [tasks],
  );

  const groups = useMemo(() => {
    const g: Record<Group, TaskRow[]> = { today: [], week: [], later: [] };
    for (const tk of open) g[groupFor(tk, now)].push(tk);
    for (const key of Object.keys(g) as Group[]) {
      g[key].sort((a, b) => (a.dueAt || "9999").localeCompare(b.dueAt || "9999"));
    }
    return g;
  }, [open, now]);

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    const goal = title.trim();
    if (!goal) return;
    setAdding(true);
    setError(null);
    const dueAt = due ? new Date(due).toISOString() : null;
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Simple to-dos stay as tasks: they do not trigger an AI run on creation.
      body: JSON.stringify({ title: goal.slice(0, 90), goal, dueAt, execute: false }),
    });
    const data = await res.json().catch(() => ({}));
    setAdding(false);
    if (!res.ok) {
      setError(data?.error?.message || "Could not add the task");
      return;
    }
    setTitle("");
    setDue("");
    announce(lang === "es" ? "Tarea añadida" : "Task added");
    load();
  }

  async function toggle(tk: TaskRow, complete: boolean) {
    setBusyId(tk.id);
    const prev = { status: tk.status, completedAt: tk.completedAt ?? null };
    // Optimistic flip so the checkbox feels instant.
    setTasks((rows) => (rows || []).map((r) => (r.id === tk.id ? { ...r, status: complete ? "completed" : "planned", completedAt: complete ? new Date().toISOString() : null } : r)));
    const res = await fetch(`/api/tasks/${tk.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: complete ? "completed" : "planned" }),
    });
    setBusyId(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data?.error?.message || "Could not update the task");
      load();
      return;
    }
    if (complete) {
      setUndo({ task: tk, prev });
      announce(lang === "es" ? `"${tk.title}" completada. Deshacer disponible.` : `"${tk.title}" completed. Undo available.`);
    } else {
      announce(lang === "es" ? "Tarea reabierta" : "Task reopened");
    }
    load();
  }

  async function undoToggle() {
    if (!undo) return;
    const { task, prev } = undo;
    setUndo(null);
    await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: prev.status, completedAt: prev.completedAt }),
    });
    announce(lang === "es" ? "Cambio deshecho" : "Change undone");
    load();
  }

  const quietLabel = quiet?.start && quiet?.end ? `${quiet.start}–${quiet.end}` : "22:00–07:00";

  function renderRow(tk: TaskRow, isDone: boolean) {
    const dueLabel = tk.dueAt ? fmtDateTime(tk.dueAt, lang) : null;
    const overdue = !isDone && tk.dueAt && Date.parse(tk.dueAt) < Date.now();
    const running = ["queued", "running"].includes(tk.status);
    return (
      <div key={tk.id} className={`task-row${isDone ? " task-done" : ""}`}>
        <label className="task-check">
          <input
            type="checkbox"
            checked={isDone}
            disabled={busyId === tk.id}
            onChange={(e) => toggle(tk, e.target.checked)}
            aria-label={isDone ? `${lang === "es" ? "Reabrir" : "Reopen"} ${tk.title}` : `${lang === "es" ? "Completar" : "Complete"} ${tk.title}`}
          />
          <span className="task-check-box" aria-hidden="true"><Check /></span>
          <span className="task-text" style={{ textDecoration: isDone ? "line-through" : "none" }}>{tk.title}</span>
        </label>
        <div className="task-meta">
          {running && <span className="status status-warn">{lang === "es" ? "En curso" : "Running"}</span>}
          {tk.status === "awaiting_approval" && <span className="status status-warn">{t("tasks.waitingApproval")}</span>}
          {overdue && <span className="status status-danger">{lang === "es" ? "Vencida" : "Overdue"}</span>}
          {dueLabel && (
            <span className="task-due">
              <Clock width={13} height={13} aria-hidden="true" /> {dueLabel}
            </span>
          )}
          {isDone && tk.completedAt && <span className="task-due">{fmtDateTime(tk.completedAt, lang)}</span>}
          {tk.conversationId && !isDone && (
            <Link href="/app/assistant" className="tiny">{lang === "es" ? "Abrir chat" : "Open chat"}</Link>
          )}
        </div>
      </div>
    );
  }

  const groupLabels: Record<Group, string> = {
    today: lang === "es" ? "Hoy" : "Today",
    week: lang === "es" ? "Esta semana" : "This week",
    later: lang === "es" ? "Más tarde" : "Later",
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{t("tasks.title")}</h1>
        <div className="page-head-meta">
          <Link href="/app/settings?tab=notifications" className="btn btn-sm">
            <Bell width={15} height={15} aria-hidden="true" /> {lang === "es" ? "Recordatorios" : "Reminders"}
          </Link>
        </div>
      </div>

      <div className="row between" style={{ marginBottom: 12, gap: 10, flexWrap: "wrap" }}>
        <div className="pill-row" role="tablist" aria-label={t("tasks.title")}>
          <button type="button" role="tab" aria-selected={tab === "open"} className={`pill${tab === "open" ? " active" : ""}`} onClick={() => setTab("open")}>
            {t("tasks.open")} <span className="pill-count">{open.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === "done"} className={`pill${tab === "done" ? " active" : ""}`} onClick={() => setTab("done")}>
            {t("tasks.done")} <span className="pill-count">{done.length}</span>
          </button>
        </div>
        <span className="tiny muted row" style={{ gap: 6 }}>
          <Clock width={14} height={14} aria-hidden="true" />
          {t("tasks.quietHours", { range: quietLabel })}
          <Link href="/app/settings?tab=notifications" className="btn-link">{lang === "es" ? "Cambiar" : "Change"}</Link>
        </span>
      </div>

      {error && <div className="banner banner-danger" role="alert" style={{ marginBottom: 12 }}>{error}</div>}

      <form className="card task-add" onSubmit={addTask} aria-label={t("tasks.addTask")}>
        <label htmlFor="new-task" className="sr-only">{t("tasks.addTask")}</label>
        <input
          id="new-task"
          placeholder={t("tasks.addPlaceholder")}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          style={{ flex: 1, minWidth: 180 }}
        />
        <label htmlFor="new-task-due" className="sr-only">{lang === "es" ? "Fecha y hora" : "Date and time"}</label>
        <input id="new-task-due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} style={{ width: 190 }} />
        <button className="btn btn-primary" disabled={adding || !title.trim()} type="submit">
          <Plus aria-hidden="true" /> {t("tasks.addTask")}
        </button>
      </form>

      {!tasks ? (
        <p className="muted">{t("common.loading")}</p>
      ) : tab === "open" ? (
        open.length === 0 ? (
          <div className="card">
            <p style={{ fontWeight: 700, marginBottom: 4 }}>{t("tasks.emptyTitle")}</p>
            <p className="muted small" style={{ marginBottom: 0 }}>{t("tasks.emptySub")}</p>
          </div>
        ) : (
          (["today", "week", "later"] as Group[]).map((g) =>
            groups[g].length === 0 ? null : (
              <section key={g} style={{ marginBottom: 18 }}>
                <h2 className="task-group-title">{groupLabels[g]}</h2>
                <div className="card card-tight">
                  {groups[g].map((tk) => renderRow(tk, false))}
                </div>
              </section>
            ),
          )
        )
      ) : done.length === 0 ? (
        <div className="card">
          <p style={{ fontWeight: 700, marginBottom: 4 }}>{lang === "es" ? "Nada completado aún" : "Nothing completed yet"}</p>
          <p className="muted small" style={{ marginBottom: 0 }}>
            {lang === "es" ? "Marca una tarea como hecha y aparecerá aquí. Puedes deshacerlo." : "Tick a task and it will appear here. You can undo it."}
          </p>
        </div>
      ) : (
        <div className="card card-tight">{done.map((tk) => renderRow(tk, true))}</div>
      )}

      {undo && (
        <div className="toast" role="status" aria-live="polite">
          <Check width={16} height={16} aria-hidden="true" />
          <span>{t("tasks.completedToast", { title: undo.task.title })}</span>
          <button type="button" className="btn-link" onClick={undoToggle}>
            <RotateCcw width={13} height={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 4 }} />
            {t("common.undo")}
          </button>
          <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => setUndo(null)} aria-label={t("common.close")}>×</button>
        </div>
      )}
    </div>
  );
}
