"use client";
import { useCallback, useEffect, useRef, useState } from "react";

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
}
interface PendingApproval {
  id: string;
  purpose: string;
  provider: string | null;
  model: string | null;
  expiresAt: string;
  dataSummary: { classification: string; categories: string[]; preview: string; minimizedPreview: string };
}

export default function AssistantPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    const res = await fetch("/api/conversations");
    const data = await res.json();
    if (res.ok) setConversations(data.conversations);
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    setPendingApproval(null);
    setNotice(null);
    const res = await fetch(`/api/conversations/${id}`);
    const data = await res.json();
    if (res.ok) setMessages(data.messages);
  }, []);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  async function newConversation() {
    const res = await fetch("/api/conversations", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const data = await res.json();
    if (res.ok) {
      await loadConversations();
      setActiveId(data.conversation.id);
      setMessages([]);
      setPendingApproval(null);
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    let convId = activeId;
    if (!convId) {
      const r = await fetch("/api/conversations", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const d = await r.json();
      if (!r.ok) {
        setError(d?.error?.message || "Could not create conversation");
        setBusy(false);
        return;
      }
      convId = d.conversation.id;
      setActiveId(convId);
      loadConversations();
    }
    const content = input;
    setInput("");
    const res = await fetch(`/api/conversations/${convId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (Array.isArray(data.messages)) setMessages(data.messages);
    if (!res.ok) {
      setError(data?.error?.message || "Request failed");
      return;
    }
    if (data.status === "approval_required") {
      setPendingApproval(data.approval);
      setNotice("Sensitive content paused: approve the exact request in Approvals before anything is sent to the model.");
    }
    loadConversations();
  }

  async function approvePending() {
    if (!pendingApproval) return;
    setBusy(true);
    setError(null);
    const approveRes = await fetch(`/api/approvals/${pendingApproval.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", expectedHash: undefined }),
    });
    if (!approveRes.ok) {
      const d = await approveRes.json().catch(() => ({}));
      setError(d?.error?.message || "Approval failed");
      setBusy(false);
      return;
    }
    const execRes = await fetch(`/api/approvals/${pendingApproval.id}/execute`, { method: "POST" });
    const execData = await execRes.json().catch(() => ({}));
    setBusy(false);
    setPendingApproval(null);
    if (!execRes.ok) {
      setError(execData?.error?.message || "Execution failed");
      return;
    }
    if (Array.isArray(execData.messages)) setMessages(execData.messages);
    setNotice(`Approved and completed via ${execData.provider || "provider"}/${execData.model || "model"}.`);
  }

  async function rejectPending() {
    if (!pendingApproval) return;
    await fetch(`/api/approvals/${pendingApproval.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "reject" }),
    });
    setPendingApproval(null);
    setNotice("Request rejected. Nothing was sent.");
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "240px 1fr", gap: 18, alignItems: "start" }}>
      <div className="card" style={{ padding: 14 }}>
        <button className="btn btn-primary btn-sm" style={{ width: "100%" }} onClick={newConversation}>+ New conversation</button>
        <div className="col mt-2" style={{ gap: 4 }}>
          {conversations.map((c) => (
            <button
              key={c.id}
              onClick={() => openConversation(c.id)}
              className={`btn btn-sm ${activeId === c.id ? "btn-primary" : "btn-ghost"}`}
              style={{ justifyContent: "flex-start", textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block" }}
              title={c.title}
            >
              {c.title}
            </button>
          ))}
          {conversations.length === 0 && <p className="tiny muted">No conversations yet.</p>}
        </div>
      </div>

      <div className="card chat-wrap">
        <div className="page-head" style={{ marginBottom: 8 }}>
          <div>
            <div className="phase">Assistant</div>
            <h1 className="page-title" style={{ fontSize: "1.2rem" }}>Privacy-gated chat</h1>
          </div>
        </div>

        {notice && <div className="banner banner-info" style={{ marginBottom: 8 }}>{notice}</div>}
        {error && <div className="banner banner-danger" style={{ marginBottom: 8 }}>{error}</div>}

        {pendingApproval && (
          <div className="banner banner-warn" style={{ marginBottom: 8 }}>
            <div className="row between">
              <div>
                <strong>Approval required</strong> — {pendingApproval.provider}/{pendingApproval.model} · {pendingApproval.dataSummary.classification}
                <div className="tiny" style={{ marginTop: 4 }}>
                  Categories: {pendingApproval.dataSummary.categories.join(", ") || "unknown"}. Preview: “{pendingApproval.dataSummary.minimizedPreview.slice(0, 180)}…”
                </div>
                <div className="tiny">Expires {new Date(pendingApproval.expiresAt).toLocaleTimeString()}</div>
              </div>
              <div className="row">
                <button className="btn btn-sm btn-ok" onClick={approvePending} disabled={busy}>Approve &amp; send</button>
                <button className="btn btn-sm btn-danger" onClick={rejectPending} disabled={busy}>Reject</button>
              </div>
            </div>
          </div>
        )}

        <div className="chat-scroll" ref={scrollRef}>
          {messages.length === 0 && (
            <p className="muted small">
              Ask anything. In demo mode the model is local and offline; in cloud mode sensitive content pauses for approval and restricted secrets are blocked.
            </p>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`msg ${m.role === "user" ? "msg-user" : "msg-assistant"}`}>
              {m.content}
              {m.role === "assistant" && (
                <div className="msg-meta">
                  {m.provider ? `${m.provider}/${m.model}` : "assistant"}
                  {m.approvalId ? " · approved disclosure" : ""}
                </div>
              )}
            </div>
          ))}
          {busy && <div className="msg msg-assistant muted">Thinking…</div>}
        </div>

        <form onSubmit={send} className="row" style={{ marginTop: 10, alignItems: "flex-end" }}>
          <textarea
            className="grow"
            placeholder="Message Cletus… (Enter to send, Shift+Enter for newline)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit();
              }
            }}
            style={{ minHeight: 54, maxHeight: 180 }}
          />
          <button className="btn btn-primary" disabled={busy || !input.trim()}>Send</button>
        </form>
      </div>
    </div>
  );
}
