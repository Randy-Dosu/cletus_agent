"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  Circle,
  History,
  LoaderCircle,
  Mic,
  Paperclip,
  Pause,
  Plus,
  SquarePen,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { chatWelcome } from "@/lib/greeting";
import { ApprovalCard, type PendingApprovalView } from "@/components/ApprovalCard";
import { useDictation } from "@/components/useDictation";
import { NewsPanel } from "@/components/NewsPanel";
import { ChatAnswer } from "@/components/ChatAnswer";
import { ProjectSandbox, type ProjectTarget, type ProjectSuggestion } from "@/components/ProjectSandbox";

interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
}
interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  provider?: string | null;
  model?: string | null;
  approvalId?: string | null;
  pendingApprovalId?: string | null;
  createdAt: string;
  classification?: string;
}
interface TaskRow {
  id: string;
  title: string;
  goal: string;
  status: string;
  conversationId?: string | null;
  resultSummary?: string | null;
  error?: string | null;
}
interface StepRow {
  id: string;
  index: number;
  title: string;
  status: string;
  kind: string;
  error?: string | null;
  result?: string | null;
}

type Failure =
  | { kind: "secret"; message: string }
  | { kind: "expired"; message: string; retryText: string }
  | { kind: "provider"; message: string; retryText: string }
  | { kind: "budget"; message: string }
  | { kind: "offline"; message: string; retryText: string }
  | { kind: "stopped"; message: string }
  | { kind: "generic"; message: string; retryText?: string };

function isRunning(t: TaskRow | null | undefined): boolean {
  return Boolean(t && ["queued", "running", "awaiting_approval", "planned"].includes(t.status) && !(t as { cancelRequested?: boolean }).cancelRequested);
}

export default function ChatPage() {
  const { t, lang, announce, readAloud, spokenLang } = usePrefs();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [image, setImage] = useState<{ mediaType: "image/png" | "image/jpeg" | "image/webp"; data: string; name: string } | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [projectTarget, setProjectTarget] = useState<ProjectTarget | null>(null);
  const [projectSuggestion, setProjectSuggestion] = useState<ProjectSuggestion | null>(null);
  const clearProjectSuggestion = useCallback(() => setProjectSuggestion(null), []);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pendingApproval, setPendingApproval] = useState<PendingApprovalView | null>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [steps, setSteps] = useState<StepRow[]>([]);
  const [activeTask, setActiveTask] = useState<TaskRow | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [online, setOnline] = useState(true);
  const [micAnnounce, setMicAnnounce] = useState("");
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [accountTimezone, setAccountTimezone] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [currentTime, setCurrentTime] = useState<Date | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastSentRef = useRef("");

  const dictation = useDictation({
    lang: spokenLang === "es" ? "es" : spokenLang === "en" ? "en" : lang,
    onTranscript: (text) => {
      // The review card's Send button submits the reviewed words, not just copies
      // them into the composer and requires a second, surprising Send click.
      void sendText([input.trim(), text].filter(Boolean).join(" "), true);
    },
    announce: (m) => { setMicAnnounce(m); announce(m); },
  });

  const loadConversations = useCallback(async () => {
    const res = await fetch("/api/conversations");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setConversations(data.conversations || []);
  }, []);

  const loadTasks = useCallback(async (conversationId: string | null) => {
    const res = await fetch("/api/tasks");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;
    const all: TaskRow[] = (data.tasks || []).filter((x: TaskRow) => x.conversationId === conversationId);
    setTasks(all);
    const current = all.sort((a, b) => (a.id < b.id ? 1 : -1))[0] || null;
    setActiveTask(current);
    if (current) {
      const dRes = await fetch(`/api/tasks/${current.id}`);
      const d = await dRes.json().catch(() => ({}));
      if (dRes.ok) {
        setSteps(d.steps || []);
        setActiveTask(d.task);
      }
    } else {
      setSteps([]);
    }
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setImage(null);
    setActiveId(id);
    setPendingApproval(null);
    setFailure(null);
    setApprovalError(null);
    setHistoryOpen(false);
    const res = await fetch(`/api/conversations/${id}`);
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setMessages(data.messages || []);
      const maybePending = (data.messages || []).find((m: Message) => m.pendingApprovalId && m.role === "user");
      if (maybePending?.pendingApprovalId) await loadPendingApproval(maybePending.pendingApprovalId);
    }
    loadTasks(id);
  }, [loadTasks]);

  async function loadPendingApproval(id: string) {
    const res = await fetch(`/api/approvals/${id}`);
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.approval && data.approval.status === "pending") {
      const a = data.approval;
      setPendingApproval({ id: a.id, purpose: a.purpose, provider: a.provider, model: a.model, expiresAt: a.expiresAt, dataSummary: a.dataSummary });
      return true;
    }
    if (res.ok && data.approval && data.approval.status === "expired") {
      setFailure({ kind: "expired", message: t("chat.approvalExpiredBody"), retryText: lastSentRef.current });
    }
    return false;
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/me", { cache: "no-store", signal: controller.signal })
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        if (controller.signal.aborted || !data?.authenticated) return;
        if (typeof data.user?.displayName === "string") setDisplayName(data.user.displayName);
        if (typeof data.user?.timezone === "string") setAccountTimezone(data.user.timezone);
        const serverTime = Date.parse(data.serverTime);
        if (Number.isFinite(serverTime)) setClockOffsetMs(serverTime - Date.now());
      })
      .catch(() => undefined) // A failed profile lookup still gets a guest greeting.
      .finally(() => { if (!controller.signal.aborted) setProfileLoaded(true); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    // Use the server's current instant so a mis-set device clock cannot make every
    // visit look like morning. The account timezone supplies the local hour.
    const refresh = () => setCurrentTime(new Date(Date.now() + clockOffsetMs));
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [clockOffsetMs]);

  useEffect(() => {
    loadConversations();
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [loadConversations]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, pendingApproval, busy, steps.length]);

  // Keep the plan card fresh while a task is running.
  useEffect(() => {
    if (!activeId) return;
    if (!activeTask || !["queued", "running"].includes(activeTask.status)) return;
    const timer = setInterval(() => loadTasks(activeId), 2500);
    return () => clearInterval(timer);
  }, [activeId, activeTask, loadTasks]);

  // Ctrl/Cmd+Shift+M starts dictation (design spec).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "M" || e.key === "m")) {
        e.preventDefault();
        dictation.press();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dictation]);

  // Read replies aloud when the user turned it on in Settings → Voice.
  const lastAssistant = useMemo(() => [...messages].reverse().find((m) => m.role === "assistant"), [messages]);
  const spokenRef = useRef<string | null>(null);
  useEffect(() => {
    if (!readAloud || !lastAssistant || spokenRef.current === lastAssistant.id) return;
    spokenRef.current = lastAssistant.id;
    speak(lastAssistant.content);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastAssistant, readAloud]);

  function speak(text: string) {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text.slice(0, 1200));
    u.lang = (spokenLang === "auto" ? lang : spokenLang) === "es" ? "es-ES" : "en-US";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  async function newConversation() {
    const res = await fetch("/api/conversations", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFailure({ kind: "generic", message: data?.error?.message || "Could not start a conversation" });
      return;
    }
    await loadConversations();
    setImage(null);
    setActiveId(data.conversation.id);
    setMessages([]);
    setPendingApproval(null);
    setFailure(null);
    setHistoryOpen(false);
    setTasks([]);
    setSteps([]);
    setActiveTask(null);
    composerRef.current?.focus();
  }

  async function patchTask(id: string, patch: Record<string, unknown>) {
    const res = await fetch(`/api/tasks/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
    return res.ok ? res.json().catch(() => ({})) : null;
  }

  async function sendText(text: string, reuseConversation = true) {
    const attachment = image;
    const content = text.trim() || (attachment ? (lang === "es" ? "Revisa esta imagen." : "Please review this image.") : "");
    if (!content || busy || imageLoading) return;
    setBusy(true);
    setFailure(null);
    setApprovalError(null);
    setPendingApproval(null);
    lastSentRef.current = content;

    if (!navigator.onLine) {
      setFailure({ kind: "offline", message: t("chat.offlineBody"), retryText: content });
      setBusy(false);
      return;
    }

    let convId = reuseConversation ? activeId : null;
    if (!convId) {
      const r = await fetch("/api/conversations", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setFailure({ kind: "generic", message: d?.error?.message || "Could not start a conversation", retryText: content });
        setBusy(false);
        return;
      }
      convId = d.conversation.id;
      setActiveId(convId);
      loadConversations();
    }

    // Optimistic user bubble so the screen responds immediately.
    const optimistic: Message = { id: `local-${Date.now()}`, role: "user", content, createdAt: new Date().toISOString() };
    setMessages((m) => [...m, optimistic]);
    setInput("");
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(`/api/conversations/${convId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content, ...(attachment ? { image: { mediaType: attachment.mediaType, data: attachment.data } } : {}) }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.messages)) setMessages(data.messages);
      if (!res.ok) {
        const code = data?.error?.code as string | undefined;
        if (code === "restricted_secret_blocked") {
          setFailure({ kind: "secret", message: t("chat.secretBody") });
        } else if (code === "budget_exhausted") {
          setFailure({ kind: "budget", message: t("chat.budgetReachedBody") });
        } else if (res.status >= 500 || res.status === 502) {
          setFailure({ kind: "provider", message: t("chat.providerUnavailableBody"), retryText: content });
        } else if (code === "approval_expired") {
          setFailure({ kind: "expired", message: t("chat.approvalExpiredBody"), retryText: content });
        } else {
          setFailure({ kind: "generic", message: data?.error?.message || "Request failed", retryText: content });
        }
        setBusy(false);
        return;
      }
      if (attachment) setImage(null);
      if (data.status === "approval_required" && data.approval) {
        setPendingApproval(data.approval);
        announce(t("approvals.approvalNeeded"));
        // Refresh sidebar badge (server layout re-renders on navigation only, so poll lightly).
      } else {
        announce(lang === "es" ? "Nueva respuesta de Cletus" : "New reply from Cletus");
      }
      loadConversations();
      loadTasks(convId);
      // Keep focus on the composer for the next message.
      setTimeout(() => composerRef.current?.focus(), 30);
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      if (aborted) {
        setFailure({ kind: "stopped", message: lang === "es" ? "Detenido. Tu mensaje no se envió." : "Stopped. Your message was not sent." });
        setInput((cur) => cur || content);
        // Reload the saved messages so the optimistic bubble is replaced by the real state.
        if (convId) {
          fetch(`/api/conversations/${convId}`).then((r) => r.json()).then((d) => { if (d.messages) setMessages(d.messages); }).catch(() => undefined);
        }
      } else {
        setFailure({ kind: "offline", message: t("chat.offlineBody"), retryText: content });
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  function send(e?: React.FormEvent) {
    e?.preventDefault();
    if (dictation.state === "review") {
      dictation.sendReview();
      return;
    }
    sendText(input, true);
  }

  async function stopTask() {
    if (busy) {
      abortRef.current?.abort();
      return;
    }
    if (activeTask && isRunning(activeTask)) {
      await patchTask(activeTask.id, { cancel: true });
      announce(t("tasks.cancelled"));
      if (activeId) loadTasks(activeId);
    }
  }

  async function approvePending() {
    if (!pendingApproval) return;
    setApprovalBusy(true);
    setApprovalError(null);
    try {
      const approveRes = await fetch(`/api/approvals/${pendingApproval.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });
      if (!approveRes.ok) {
        const d = await approveRes.json().catch(() => ({}));
        const code = d?.error?.code;
        if (approveRes.status === 410 || code === "approval_expired") {
          setPendingApproval(null);
          setFailure({ kind: "expired", message: t("chat.approvalExpiredBody"), retryText: lastSentRef.current });
        } else {
          setApprovalError(d?.error?.message || "Approval failed");
        }
        setApprovalBusy(false);
        return;
      }
      const execRes = await fetch(`/api/approvals/${pendingApproval.id}/execute`, { method: "POST" });
      const execData = await execRes.json().catch(() => ({}));
      if (!execRes.ok) {
        setApprovalError(execData?.error?.message || "Execution failed");
        setApprovalBusy(false);
        return;
      }
      if (Array.isArray(execData.messages)) setMessages(execData.messages);
      setPendingApproval(null);
      announce(lang === "es" ? "Enviado. La respuesta está en el chat." : "Sent. The reply is in the chat.");
      if (activeId) fetch(`/api/conversations/${activeId}`).then((r) => r.json()).then((d) => { if (d.messages) setMessages(d.messages); }).catch(() => undefined);
    } finally {
      setApprovalBusy(false);
    }
  }

  async function declinePending() {
    if (!pendingApproval) return;
    setApprovalBusy(true);
    setApprovalError(null);
    const res = await fetch(`/api/approvals/${pendingApproval.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "reject" }),
    });
    setApprovalBusy(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setApprovalError(d?.error?.message || "Could not decline");
      return;
    }
    setPendingApproval(null);
    announce(t("approvals.notSent"));
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    await fetch(`/api/conversations/${deleteTarget.id}`, { method: "DELETE" });
    setDeleteBusy(false);
    setDeleteTarget(null);
    if (activeId === deleteTarget.id) {
      setActiveId(null);
      setMessages([]);
      setPendingApproval(null);
      setActiveTask(null);
      setSteps([]);
    }
    loadConversations();
  }

  async function makePlan() {
    if (!activeId || busy) return;
    // Find the last user message as the goal for the plan.
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    setBusy(true);
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: lastUser.content.slice(0, 80), goal: lastUser.content, conversationId: activeId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFailure({ kind: "generic", message: data?.error?.message || "Could not create the plan" });
      setBusy(false);
      return;
    }
    await fetch("/api/cron/tick", { method: "POST" }).catch(() => undefined);
    await loadTasks(activeId);
    setBusy(false);
    announce(lang === "es" ? "Plan iniciado" : "Plan started");
  }

  const activeConversation = conversations.find((c) => c.id === activeId);
  const taskRunning = isRunning(activeTask);
  const canStop = busy || taskRunning;
  const showEmpty = messages.length === 0 && !busy;

  function taskSideStatus(task: TaskRow): { cls: string; label: string } {
    if (task.status === "completed") return { cls: "status-ok", label: lang === "es" ? "Completado" : "Completed" };
    if (task.status === "partially_completed") return { cls: "status-warn", label: lang === "es" ? "Parcial" : "Partly done" };
    if (task.status === "failed") return { cls: "status-danger", label: lang === "es" ? "Falló" : "Failed" };
    if (task.status === "cancelled") return { cls: "status-muted", label: lang === "es" ? "Detenida" : "Stopped" };
    if (task.status === "awaiting_approval") return { cls: "status-warn", label: lang === "es" ? "Esperando aprobación" : "Waiting for approval" };
    return { cls: "status-warn", label: t("chat.waitingNext") };
  }

  return (
    <div className="chat-column">
      <header className="chat-head">
        <div className="row" style={{ gap: 8, minWidth: 0 }}>
          <h1 className="chat-title">{activeConversation?.title || (activeId ? t("chat.newConversation") : "Chat")}</h1>
          {dictation.state === "recording" && (
            <span className="mic-pill"><span className="mic-rec-dot" aria-hidden="true" />{t("chat.micOn")}</span>
          )}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={() => setHistoryOpen(true)} title={lang === "es" ? "Conversaciones" : "Conversations"}>
            <History aria-hidden="true" /> <span>{lang === "es" ? "Historial" : "History"}</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={newConversation} title={t("chat.newConversation")}>
            <SquarePen aria-hidden="true" /> <span className="sr-only">{t("chat.newConversation")}</span>
            <span aria-hidden="true">{lang === "es" ? "Nuevo" : "New"}</span>
          </button>
          <button type="button" className="btn" onClick={stopTask} disabled={!canStop}>
            {t("chat.stopTask")}
          </button>
        </div>
      </header>

      <div className="chat-scroll" ref={scrollRef} aria-live="polite">
        {showEmpty && (
          <div className="col" style={{ gap: 4 }}>
            <p className="chat-welcome">{profileLoaded && currentTime ? chatWelcome(currentTime, displayName, lang, accountTimezone) : t("chat.emptyTitle")}</p>
            <p className="muted" style={{ marginBottom: 0 }}>{t("chat.emptySub")}</p>
            <NewsPanel />
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role === "user" ? "msg-user" : "msg-assistant"}`}>
            {m.role === "assistant" ? <ChatAnswer content={m.content} targetPath={projectTarget?.path} onSuggest={projectTarget ? (text) => { setProjectSuggestion({ target: projectTarget, text }); } : undefined} /> : m.content}
            {m.role === "assistant" && (
              <>
                <div className="msg-meta">
                  {m.provider ? `${m.provider}/${m.model || "model"}` : "Cletus"}
                  {m.approvalId ? ` · ${lang === "es" ? "aprobado por ti" : "approved by you"}` : ""}
                </div>
                <div className="msg-actions">
                  <button type="button" className="btn-link" onClick={() => speak(m.content)}>
                    <Volume2 width={14} height={14} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 4 }} />
                    {t("chat.readAloud")}
                  </button>
                </div>
              </>
            )}
          </div>
        ))}

        {busy && !pendingApproval && (
          <div className="plan-card" role="status">
            <div className="row" style={{ gap: 8 }}>
              <LoaderCircle width={16} height={16} aria-hidden="true" style={{ animation: "cletus-pulse 1.2s ease-in-out infinite" }} />
              <span style={{ fontWeight: 600, fontSize: 14 }}>{t("chat.answering")}</span>
            </div>
          </div>
        )}

        {activeTask && (
          <section className="plan-card" aria-label={t("tasks.planSteps")}>
            <div className="row between" style={{ marginBottom: 8 }}>
              <p className="plan-title" style={{ margin: 0 }}>
                {steps.length > 0
                  ? t("chat.plan", { n: Math.min(steps.length, steps.filter((s) => ["completed", "skipped"].includes(s.status)).length + 1), total: steps.length })
                  : activeTask.title}
              </p>
              {activeTask.status === "completed" ? (
                <button type="button" className="btn-link" onClick={() => loadTasks(activeId)}>{t("common.refresh")}</button>
              ) : null}
            </div>
            {steps.length === 0 && (
              <p className="muted small" style={{ margin: 0 }}>
                <span className={`status ${taskSideStatus(activeTask).cls}`}>{taskSideStatus(activeTask).label}</span>
              </p>
            )}
            <ol className="plan-steps">
              {steps.map((s) => {
                const done = ["completed", "skipped"].includes(s.status);
                const waiting = ["awaiting_approval", "running"].includes(s.status) || (s.status === "pending" && taskRunning);
                const failed = s.status === "failed";
                return (
                  <li key={s.id} className={`plan-step ${done ? "plan-step-done" : failed ? "plan-step-failed" : waiting ? "plan-step-waiting" : "plan-step-pending"}`}>
                    {done ? <Check aria-hidden="true" /> : failed ? <X aria-hidden="true" /> : waiting ? <Pause aria-hidden="true" /> : <Circle aria-hidden="true" />}
                    <span>
                      {s.title}
                      {waiting && s.status === "awaiting_approval" ? `: ${lang === "es" ? "esperando tu decisión" : "waiting for you"}` : ""}
                      {failed && s.error ? <span className="plan-step-note"> — {s.error.slice(0, 120)}</span> : null}
                    </span>
                  </li>
                );
              })}
            </ol>
            {activeTask.resultSummary && (
              <p className="small muted" style={{ margin: "10px 0 0", whiteSpace: "pre-wrap" }}>{activeTask.resultSummary}</p>
            )}
            {activeTask.id && !taskRunning && activeTask.status === "completed" && (
              <p className="tiny muted" style={{ margin: "8px 0 0" }}>
                <Link href="/app/tasks">{lang === "es" ? "Ver en Tareas" : "View in Tasks"}</Link>
              </p>
            )}
          </section>
        )}

        {pendingApproval && (
          <ApprovalCard
            approval={pendingApproval}
            busy={approvalBusy}
            error={approvalError}
            onSend={approvePending}
            onDecline={declinePending}
          />
        )}

        {failure && (
          <div className={`banner ${failure.kind === "budget" || failure.kind === "expired" ? "banner-warn" : "banner-danger"}`} role="alert">
            <strong>
              {failure.kind === "secret" && t("chat.secretDetected")}
              {failure.kind === "expired" && t("chat.approvalExpired")}
              {failure.kind === "provider" && t("chat.providerUnavailable")}
              {failure.kind === "budget" && t("chat.budgetReached")}
              {failure.kind === "offline" && t("chat.offline")}
              {failure.kind === "stopped" && (lang === "es" ? "Detenido" : "Stopped")}
              {failure.kind === "generic" && (lang === "es" ? "Algo salió mal" : "Something went wrong")}
            </strong>
            <div>{failure.message}</div>
            <div className="row" style={{ marginTop: 8, gap: 8 }}>
              {failure.kind === "secret" && (
                <button type="button" className="btn btn-sm" onClick={() => { setInput(lastSentRef.current); setFailure(null); composerRef.current?.focus(); }}>
                  {t("chat.editMessage")}
                </button>
              )}
              {("retryText" in failure) && failure.retryText && (
                <button type="button" className="btn btn-sm" onClick={() => { const text = (failure as { retryText: string }).retryText; setFailure(null); sendText(text, true); }}>
                  {failure.kind === "expired" ? t("chat.askAgain") : t("common.retry")}
                </button>
              )}
              {failure.kind === "budget" && (
                <Link href="/app/settings?tab=budget" className="btn btn-sm">{t("chat.viewUsage")}</Link>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Dictation consent card */}
      {dictation.state === "consent" && (
        <section className="mic-card" aria-label={t("chat.micConsentTitle")}>
          <h3>{t("chat.micConsentTitle")}</h3>
          <p className="small" style={{ marginBottom: 6 }}>{t("chat.micConsentBody")}</p>
          {dictation.whyOpen && <p className="small muted">{t("chat.micWhyBody")}</p>}
          <div className="approval-actions">
            <button type="button" className="btn btn-primary" onClick={dictation.allow}>{t("chat.micAllow")}</button>
            <button type="button" className="btn" onClick={dictation.notNow}>{t("chat.micNotNow")}</button>
            <button type="button" className="btn-link" onClick={() => dictation.setWhyOpen((v) => !v)} aria-expanded={dictation.whyOpen}>{t("chat.micWhy")}</button>
          </div>
        </section>
      )}

      {/* Recording card */}
      {dictation.state === "recording" && (
        <section className="mic-card mic-recording" aria-label={t("chat.micRecording")} aria-live="assertive">
          <div className="row between">
            <div className="row" style={{ gap: 8 }}>
              <span className="mic-rec-dot" aria-hidden="true" />
              <strong>{t("chat.micRecording")}</strong>
              <span className="mono">{Math.floor(dictation.elapsed / 60)}:{String(dictation.elapsed % 60).padStart(2, "0")}</span>
              <span className="mic-wave" aria-hidden="true"><span /><span /><span /><span /></span>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-sm" onClick={dictation.cancel}>{t("common.cancel")}</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={dictation.stop}>{t("common.stop")}</button>
            </div>
          </div>
          <p className="small muted" style={{ margin: "8px 0 0", minHeight: 20 }}>{dictation.liveText || "…"}</p>
        </section>
      )}

      {dictation.state === "processing" && (
        <section className="mic-card mic-review" role="status">
          <div className="row" style={{ gap: 8 }}>
            <LoaderCircle width={16} height={16} aria-hidden="true" />
            <span>{t("chat.micProcessing")}</span>
            <button type="button" className="btn-link" onClick={dictation.cancel} style={{ marginLeft: "auto" }}>{t("common.cancel")}</button>
          </div>
        </section>
      )}

      {dictation.state === "review" && (
        <section className="mic-card mic-review" aria-label={t("chat.micReview")}>
          <div className="row between" style={{ marginBottom: 6 }}>
            <strong style={{ fontSize: 14 }}>{t("chat.micReview")}</strong>
            <span className="tiny muted">{lang === "es" ? "Habla" : "Spoken"} · {spokenLang === "auto" ? (lang === "es" ? "Español" : "English") : spokenLang === "es" ? "Español" : "English"}</span>
          </div>
          <textarea
            aria-label={t("chat.micReview")}
            value={dictation.reviewText}
            onChange={(e) => dictation.setReviewText(e.target.value)}
            style={{ minHeight: 64 }}
          />
          <div className="row between" style={{ marginTop: 8 }}>
            <span className="tiny muted">{t("chat.micReviewHint")}</span>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-sm" onClick={dictation.discard}>{t("chat.micDiscard")}</button>
              <button type="button" className="btn btn-sm" onClick={dictation.recordAgain}>{t("chat.micRecordAgain")}</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={dictation.sendReview} disabled={!dictation.reviewText.trim() || busy}>{t("common.send")}</button>
            </div>
          </div>
        </section>
      )}

      {dictation.state === "blocked" && (
        <section className="mic-card mic-blocked" role="alert">
          <h3>{t(dictation.errorCode === "not-allowed" || dictation.errorCode === "service-not-allowed" ? "chat.micBlockedTitle" : "chat.micErrorTitle")}</h3>
          <p className="small">{t(dictation.errorCode === "network" ? "chat.micNetworkError" : dictation.errorCode === "audio-capture" ? "chat.micDeviceError" : dictation.errorCode === "not-allowed" || dictation.errorCode === "service-not-allowed" ? "chat.micBlockedBody" : "chat.micOtherError")}</p>
          <div className="row mic-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={dictation.press}>{t("common.retry")}</button>
            <button type="button" className="btn btn-sm" onClick={dictation.dismiss}>{t("chat.micKeepTyping")}</button>
          </div>
        </section>
      )}

      {dictation.state === "nothing_heard" && (
        <section className="mic-card" role="status">
          <p className="small" style={{ marginBottom: 8 }}>{t("chat.micNothingHeard")}</p>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={dictation.recordAgain}>{t("common.retry")}</button>
            <button type="button" className="btn btn-sm" onClick={dictation.dismiss}>{t("chat.micKeepTyping")}</button>
          </div>
        </section>
      )}

      {dictation.state === "unsupported" && (
        <p className="tiny muted" style={{ marginBottom: 8 }}>{t("chat.micUnsupported")}</p>
      )}
      <span className="sr-only" role="status" aria-live="polite">{micAnnounce}</span>

      {messages.length > 0 && !busy && !pendingApproval && (
        <div className="row" style={{ marginTop: 8, marginBottom: 8, gap: 10 }}>
          <button type="button" className="btn-link tiny" onClick={makePlan} disabled={busy}>
            <Plus width={13} height={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 3 }} />
            {lang === "es" ? "Convertir en plan con pasos" : "Turn this into a plan with steps"}
          </button>
          <span className="tiny muted">{lang === "es" ? "Verás cada paso y podrás detenerlo." : "You will see each step and can stop it."}</span>
        </div>
      )}

      {image && <div className="card small" style={{ marginBottom: 8 }}>
        <strong>{image.name}</strong> · {lang === "es" ? "La imagen se enviará al proveedor de IA; no se guarda para mensajes posteriores. La detección de secretos no analiza imágenes; no incluyas datos privados ni secretos." : "The image will be sent to your AI provider and is not retained for follow-up messages. Secret detection does not scan images; do not include private information or secrets."}
        <button type="button" className="btn-link" onClick={() => setImage(null)} disabled={busy} style={{ marginLeft: 8 }}>{lang === "es" ? "Quitar" : "Remove"}</button>
      </div>}
      <ProjectSandbox lang={lang} onTargetChange={setProjectTarget} suggestion={projectSuggestion} clearSuggestion={clearProjectSuggestion} onAsk={(text) => { setInput(text); composerRef.current?.focus(); }} />
      <form className="composer" onSubmit={send}>
        <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024 || !file.size) {
            setFailure({ kind: "generic", message: lang === "es" ? "Elige una imagen PNG, JPEG o WebP de hasta 2 MB." : "Choose a PNG, JPEG or WebP image of up to 2 MB." });
            return;
          }
          setImageLoading(true);
          const reader = new FileReader();
          reader.onload = () => {
            const data = typeof reader.result === "string" ? reader.result.split(",")[1] : "";
            if (data) setImage({ mediaType: file.type as "image/png" | "image/jpeg" | "image/webp", data, name: file.name });
            setImageLoading(false);
          };
          reader.onerror = () => { setImageLoading(false); setFailure({ kind: "generic", message: "Could not read image" }); };
          reader.readAsDataURL(file);
        }} />
        <button type="button" className="icon-btn" disabled={busy || imageLoading} onClick={() => imageInputRef.current?.click()} aria-label={lang === "es" ? "Adjuntar imagen" : "Attach image"} title={lang === "es" ? "Adjuntar imagen" : "Attach image"}><Paperclip aria-hidden="true" /></button>
        <label htmlFor="chat-input" className="sr-only">{t("chat.placeholder")}</label>
        <textarea
          id="chat-input"
          ref={composerRef}
          rows={1}
          placeholder={t("chat.placeholder")}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit();
            }
          }}
          style={{ height: "auto" }}
        />
        {dictation.state !== "unsupported" && (
          <button
            type="button"
            className="icon-btn"
            onClick={dictation.press}
            title={t("chat.micTooltip")}
            aria-label={t("chat.micTooltip")}
            aria-pressed={dictation.state === "recording"}
          >
            <Mic aria-hidden="true" />
          </button>
        )}
        <button type="submit" className="composer-send" disabled={busy || imageLoading || (!input.trim() && !image && dictation.state !== "review")}>
          {t("common.send")}
        </button>
      </form>

      {/* History sheet */}
      {historyOpen && (
        <div className="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setHistoryOpen(false); }}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={lang === "es" ? "Conversaciones" : "Conversations"}>
            <div className="sheet-head">
              <strong>{lang === "es" ? "Conversaciones" : "Conversations"}</strong>
              <button type="button" className="icon-btn" onClick={() => setHistoryOpen(false)} aria-label={t("common.close")}><X aria-hidden="true" /></button>
            </div>
            <button type="button" className="btn btn-primary" onClick={newConversation} style={{ marginBottom: 10 }}>
              <Plus aria-hidden="true" /> {t("chat.newConversation")}
            </button>
            <div className="col" style={{ gap: 6 }}>
              {conversations.length === 0 && <p className="muted small">{t("chat.emptyTitle")}</p>}
              {conversations.map((c) => (
                <div key={c.id} className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <button
                    type="button"
                    className={`approval-item${activeId === c.id ? " selected" : ""}`}
                    onClick={() => openConversation(c.id)}
                    style={{ flex: 1, minWidth: 0 }}
                  >
                    <div className="approval-item-title" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title}</div>
                    <div className="approval-item-sub">{new Date(c.updatedAt).toLocaleDateString(lang === "es" ? "es-ES" : "en-GB")}</div>
                  </button>
                  <button type="button" className="icon-btn" onClick={() => setDeleteTarget(c)} aria-label={`${t("common.delete")} ${c.title}`} title={t("common.delete")}>
                    <Trash2 aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Delete conversation dialog */}
      {deleteTarget && (
        <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setDeleteTarget(null); }}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="del-conv-title">
            <h2 id="del-conv-title">{t("chat.deleteTitle")}</h2>
            <p className="muted">{t("chat.deleteBody")}</p>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}>{t("common.cancel")}</button>
              <button type="button" className="btn btn-danger" onClick={confirmDelete} disabled={deleteBusy}>{deleteBusy ? t("common.working") : t("common.delete")}</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
