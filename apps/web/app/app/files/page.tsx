"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { FileText, Search, Trash2, Upload, X } from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { ApprovalCard, type PendingApprovalView } from "@/components/ApprovalCard";
import { fmtBytes } from "@/lib/format";

interface FileRow {
  id: string;
  filename: string;
  mime: string;
  size: number;
  kind: string;
  status: "uploaded" | "processing" | "parsed" | "failed" | "deleted";
  scanStatus: "quarantined" | "validated" | "rejected";
  error?: string | null;
  pageCount?: number | null;
  createdAt: string;
}

const ACCEPT = ".pdf,.docx,.txt,.md,.csv,.json,.xlsx,.zip";
const MAX_BYTES = 10 * 1024 * 1024;

export default function FilesPage() {
  const { t, lang, announce } = usePrefs();
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [used, setUsed] = useState(0);
  const [quota, setQuota] = useState(500 * 1024 * 1024);
  const [query, setQuery] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<{ name: string; pct: number } | null>(null);
  const [checking, setChecking] = useState<Record<string, number>>({}); // fileId -> percent
  const [deleteTarget, setDeleteTarget] = useState<FileRow | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [askFile, setAskFile] = useState<FileRow | null>(null);
  const [askMode, setAskMode] = useState<"summarize" | "ask">("summarize");
  const [askText, setAskText] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askAnswer, setAskAnswer] = useState<{ text: string; from: string } | null>(null);
  const [askApproval, setAskApproval] = useState<PendingApprovalView | null>(null);
  const [askApprovalBusy, setAskApprovalBusy] = useState(false);
  const [askApprovalError, setAskApprovalError] = useState<string | null>(null);
  const [askApprovalId, setAskApprovalId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/files");
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setFiles(data.files || []);
      setUsed(data.usedBytes || 0);
      setQuota(data.quotaBytes || 500 * 1024 * 1024);
    } else {
      setError(data?.error?.message || "Could not load files");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Poll files that are still being checked (progress is shown in the row).
  const hasActive = (files || []).some((f) => f.status === "processing" || f.status === "uploaded");
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(load, 2500);
    return () => clearInterval(timer);
  }, [hasActive, load]);

  // Fake-but-honest progress: the server reports status, and we show an indeterminate bar ticking up while it processes.
  useEffect(() => {
    const active = (files || []).filter((f) => f.status === "processing" || f.status === "uploaded");
    if (active.length === 0) return;
    const timer = setInterval(() => {
      setChecking((cur) => {
        const next = { ...cur };
        for (const f of active) next[f.id] = Math.min(95, (next[f.id] || 10) + 7);
        return next;
      });
    }, 900);
    return () => clearInterval(timer);
  }, [files]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (files || []).filter((f) => !q || f.filename.toLowerCase().includes(q));
  }, [files, query]);

  const pct = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;

  async function uploadOne(file: File) {
    setError(null);
    if (file.size > MAX_BYTES) {
      setError(t("files.tooLarge", { name: file.name }));
      return;
    }
    setUploading({ name: file.name, pct: 0 });
    const form = new FormData();
    form.append("file", file);
    // Use XHR for upload progress.
    const outcome = await new Promise<{ ok: boolean; data: Record<string, unknown>; status: number }>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/files");
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) setUploading({ name: file.name, pct: Math.round((e.loaded / e.total) * 100) });
      };
      xhr.onload = () => {
        let data: Record<string, unknown> = {};
        try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
        resolve({ ok: xhr.status >= 200 && xhr.status < 300, data, status: xhr.status });
      };
      xhr.onerror = () => resolve({ ok: false, data: {}, status: 0 });
      xhr.send(form);
    });
    setUploading(null);
    if (!outcome.ok) {
      const e = outcome.data?.error as { code?: string; message?: string } | undefined;
      if (outcome.status === 413 && e?.code === "quota_exceeded" && /per-file/i.test(e?.message || "")) {
        setError(t("files.tooLarge", { name: file.name }));
      } else if (outcome.status === 413) {
        setError(t("files.quotaFull", { used: fmtBytes(used), quota: fmtBytes(quota) }));
      } else if (outcome.status === 415) {
        setError(t("files.unsupportedType", { name: file.name }));
      } else {
        setError(e?.message || "Upload failed");
      }
      return;
    }
    const record = outcome.data.file as FileRow | undefined;
    await load();
    if (record) {
      // A supported file starts "Checking" right away — processing is an explicit user instruction.
      setChecking((cur) => ({ ...cur, [record.id]: 10 }));
      await fetch(`/api/files/${record.id}/process`, { method: "POST" }).catch(() => undefined);
      await load();
    }
    announce(lang === "es" ? `"${file.name}" subido` : `"${file.name}" uploaded`);
  }

  async function onFiles(list: FileList | File[]) {
    for (const f of Array.from(list)) {
      await uploadOne(f);
    }
    if (inputRef.current) inputRef.current.value = "";
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setRemoving(deleteTarget.id);
    const res = await fetch(`/api/files/${deleteTarget.id}`, { method: "DELETE" });
    setRemoving(null);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d?.error?.message || "Could not delete the file");
      return;
    }
    setDeleteTarget(null);
    announce(lang === "es" ? "Archivo eliminado" : "File deleted");
    load();
  }

  async function cancelCheck(f: FileRow) {
    // Stop waiting on this file: cancel removes it (nothing is analysed).
    await fetch(`/api/files/${f.id}`, { method: "DELETE" });
    load();
  }

  async function ask(mode: "summarize" | "ask") {
    if (!askFile) return;
    if (mode === "ask" && !askText.trim()) return;
    setAskBusy(true);
    setAskAnswer(null);
    setAskApproval(null);
    setAskApprovalError(null);
    const res = await fetch("/api/files/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(mode === "summarize" ? { mode, fileId: askFile.id } : { question: askText.trim(), fileIds: [askFile.id] }),
    });
    const data = await res.json().catch(() => ({}));
    setAskBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Could not ask about this file");
      return;
    }
    if (data.status === "approval_required" && data.approval) {
      setAskApprovalId(data.approvalId);
      setAskApproval({ id: data.approval.id, purpose: data.approval.purpose, provider: data.approval.provider, model: data.approval.model, expiresAt: data.approval.expiresAt, dataSummary: data.approval.dataSummary });
    } else if (data.status === "answered") {
      setAskAnswer({ text: mode === "summarize" ? data.summary : data.answer, from: `${data.provider || "provider"}/${data.model || "model"}` });
    }
  }

  async function approveAsk() {
    if (!askApprovalId || !askFile) return;
    setAskApprovalBusy(true);
    setAskApprovalError(null);
    const aRes = await fetch(`/api/approvals/${askApprovalId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "approve" }) });
    if (!aRes.ok) {
      const d = await aRes.json().catch(() => ({}));
      setAskApprovalError(d?.error?.message || "Approval failed");
      setAskApprovalBusy(false);
      return;
    }
    const res = await fetch("/api/files/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(askMode === "summarize" ? { mode: "summarize", fileId: askFile.id, approvalId: askApprovalId } : { question: askText.trim(), fileIds: [askFile.id], approvalId: askApprovalId }),
    });
    const data = await res.json().catch(() => ({}));
    setAskApprovalBusy(false);
    setAskApproval(null);
    if (res.ok && data.status === "answered") {
      setAskAnswer({ text: askMode === "summarize" ? data.summary : data.answer, from: `${data.provider || "provider"}/${data.model || "model"}` });
    } else if (!res.ok) {
      setAskApprovalError(data?.error?.message || "Could not complete the request");
    }
  }

  async function declineAsk() {
    if (!askApprovalId) return;
    await fetch(`/api/approvals/${askApprovalId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reject" }) });
    setAskApproval(null);
    setAskApprovalId(null);
  }

  function statusFor(f: FileRow): { label: string; cls: string; hint?: string } {
    if (f.status === "failed") {
      const msg = f.error || "";
      if (/scanned|no extractable|empty|selectable text|ocr/i.test(msg)) {
        return { label: t("files.notSupported"), cls: "status-warn", hint: t("files.scannedHint") };
      }
      if (/password|cipher|protected/i.test(msg)) {
        return { label: t("files.notSupported"), cls: "status-warn", hint: t("files.passwordHint") };
      }
      if (/corrupt|zip|xml|invalid|damaged/i.test(msg)) {
        return { label: t("files.notSupported"), cls: "status-warn", hint: t("files.corruptHint") };
      }
      return { label: t("files.notSupported"), cls: "status-danger", hint: t("files.parseFailed") };
    }
    if (f.status === "parsed") return { label: t("files.ready"), cls: "status-ok" };
    if (f.status === "processing") return { label: `${t("files.checking")} ${checking[f.id] || 40}%`, cls: "status-warn" };
    return { label: `${t("files.checking")} ${checking[f.id] || 10}%`, cls: "status-warn" };
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{t("files.title")} <span className="phase">{t("files.beta")}</span></h1>
        <div className="page-head-meta">
          <span>{t("files.quota", { used: fmtBytes(used), quota: fmtBytes(quota) })}</span>
        </div>
      </div>

      <div className="quota-meter" aria-label={t("files.quota", { used: fmtBytes(used), quota: fmtBytes(quota) })}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="tiny muted" style={{ marginTop: -10, marginBottom: 16 }}>{t("files.betaNote")}</p>

      {error && (
        <div className="banner banner-danger" role="alert" style={{ marginBottom: 12 }}>
          <div className="row between">
            <span>{error}</span>
            <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => setError(null)} aria-label={t("common.close")}><X aria-hidden="true" /></button>
          </div>
        </div>
      )}

      <div
        className={`dropzone${dragOver ? " dropzone-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files?.length) onFiles(e.dataTransfer.files); }}
      >
        <Upload aria-hidden="true" />
        <p className="dropzone-title">{t("files.dropTitle")}</p>
        <p className="muted small" style={{ marginBottom: 10 }}>{t("files.dropSub")}</p>
        <input ref={inputRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files?.length) onFiles(e.target.files); }} aria-label={t("files.choose")} />
        <button type="button" className="btn" onClick={() => inputRef.current?.click()} disabled={Boolean(uploading)}>
          {uploading ? t("files.uploading", { pct: uploading.pct }) : t("files.choose")}
        </button>
        <p className="tiny muted" style={{ marginTop: 10, marginBottom: 0 }}>{t("files.privacyNote")}</p>
      </div>

      <div className="files-toolbar">
        <div className="input-wrap" style={{ maxWidth: 320, flex: 1 }}>
          <Search width={16} height={16} aria-hidden="true" style={{ position: "absolute", left: 10, top: 11, color: "var(--muted)" }} />
          <input
            aria-label={lang === "es" ? "Buscar archivos" : "Search files"}
            placeholder={lang === "es" ? "Buscar archivos" : "Search files"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ paddingLeft: 34 }}
          />
        </div>
        <span className="tiny muted">{files ? (lang === "es" ? `${visible.length} archivos` : `${visible.length} files`) : ""}</span>
      </div>

      {!files ? (
        <p className="muted">{t("common.loading")}</p>
      ) : visible.length === 0 ? (
        <div className="card">
          <p style={{ fontWeight: 700, marginBottom: 4 }}>{query ? t("files.noMatch") : t("files.noFiles")}</p>
          <p className="muted small" style={{ marginBottom: 0 }}>{query ? t("files.noMatchSub") : t("files.emptySub")}</p>
        </div>
      ) : (
        <div className="card card-tight">
          {visible.map((f) => {
            const st = statusFor(f);
            const checkingFile = f.status === "processing" || f.status === "uploaded";
            return (
              <div key={f.id} className="file-row">
                <span className="file-icon" aria-hidden="true"><FileText /></span>
                <div className="file-main">
                  <div className="file-name">{f.filename}</div>
                  <div className="file-meta">
                    {fmtBytes(f.size)}
                    {f.pageCount ? ` · ${f.pageCount} ${lang === "es" ? "págs." : "pp."}` : ""}
                    {" · "}
                    {new Date(f.createdAt).toLocaleDateString(lang === "es" ? "es-ES" : "en-GB", { day: "numeric", month: "short" })}
                  </div>
                  {st.hint && <div className="file-hint">{st.hint}</div>}
                </div>
                <span className={`status ${st.cls}`}>{st.label}</span>
                <div className="file-actions">
                  {checkingFile ? (
                    <button type="button" className="btn-link" onClick={() => cancelCheck(f)}>{t("common.cancel")}</button>
                  ) : f.status === "parsed" ? (
                    <>
                      <button type="button" className="btn btn-sm" onClick={() => { setAskFile(f); setAskMode("summarize"); setAskText(""); setAskAnswer(null); setAskApproval(null); setAskApprovalError(null); setAskApprovalId(null); }}>
                        {lang === "es" ? "Preguntar" : "Ask"}
                      </button>
                      <button type="button" className="btn-link danger-link" onClick={() => setDeleteTarget(f)} disabled={removing === f.id}>
                        {t("common.delete")}
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn btn-sm" onClick={() => { setAskFile(f); setAskMode("summarize"); setAskText(""); setAskAnswer(null); setAskApproval(null); setAskApprovalError(null); setAskApprovalId(null); }}>
                        {lang === "es" ? "Preguntar" : "Ask"}
                      </button>
                      <button type="button" className="btn-link danger-link" onClick={() => setDeleteTarget(f)} disabled={removing === f.id}>
                        {t("common.delete")}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="tiny muted" style={{ marginTop: 14 }}>
        {lang === "es" ? "Tus archivos son privados. Solo tú puedes verlos y nada se analiza hasta que lo pidas." : "Your files are private. Only you can see them, and nothing is analysed until you ask."}{" "}
        <Link href="/app/settings?tab=privacy">{lang === "es" ? "Privacidad" : "Privacy"}</Link>
      </p>

      {/* Ask about this file panel */}
      {askFile && (
        <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !askBusy) setAskFile(null); }}>
          <div className="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="ask-file-title">
            <div className="row between" style={{ marginBottom: 6 }}>
              <h2 id="ask-file-title" style={{ margin: 0 }}>{lang === "es" ? "Preguntar sobre este archivo" : "Ask about this file"}</h2>
              <button type="button" className="icon-btn" onClick={() => setAskFile(null)} aria-label={t("common.close")}><X aria-hidden="true" /></button>
            </div>
            <p className="small muted" style={{ marginTop: 0 }}>{askFile.filename}</p>
            <div className="pill-row" role="tablist" style={{ marginBottom: 10 }}>
              <button type="button" role="tab" aria-selected={askMode === "summarize"} className={`pill${askMode === "summarize" ? " active" : ""}`} onClick={() => setAskMode("summarize")}>
                {lang === "es" ? "Resumir" : "Summarise"}
              </button>
              <button type="button" role="tab" aria-selected={askMode === "ask"} className={`pill${askMode === "ask" ? " active" : ""}`} onClick={() => setAskMode("ask")}>
                {lang === "es" ? "Hacer una pregunta" : "Ask a question"}
              </button>
            </div>
            {askMode === "ask" && (
              <div className="field">
                <label htmlFor="ask-q">{lang === "es" ? "Tu pregunta" : "Your question"}</label>
                <input id="ask-q" value={askText} onChange={(e) => setAskText(e.target.value)} placeholder={lang === "es" ? "¿Cuál es la fecha límite?" : "What is the deadline?"} />
              </div>
            )}
            {askFile.status !== "parsed" && (
              <div className="banner banner-warn" style={{ marginBottom: 10 }}>
                {lang === "es" ? "Este archivo no se pudo analizar, así que Cletus no puede leerlo." : "This file could not be analysed, so Cletus cannot read it."}
              </div>
            )}
            {askApproval && (
              <ApprovalCard
                approval={askApproval}
                busy={askApprovalBusy}
                error={askApprovalError}
                onSend={() => { setAskApprovalBusy(true); void approveAsk(); }}
                onDecline={() => { void declineAsk(); }}
              />
            )}
            {askAnswer && (
              <div className="card" style={{ marginTop: 10 }}>
                <p className="tiny muted" style={{ marginBottom: 4 }}>{askAnswer.from}</p>
                <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{askAnswer.text}</p>
              </div>
            )}
            {!askApproval && (
              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setAskFile(null)}>{t("common.close")}</button>
                <button type="button" className="btn btn-primary" disabled={askBusy || askFile.status !== "parsed" || (askMode === "ask" && !askText.trim())} onClick={() => ask(askMode)}>
                  {askBusy ? t("common.working") : askMode === "summarize" ? (lang === "es" ? "Resumir archivo" : "Summarise file") : (lang === "es" ? "Preguntar" : "Ask")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      {deleteTarget && (
        <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setDeleteTarget(null); }}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="del-file-title">
            <h2 id="del-file-title">{lang === "es" ? "¿Eliminar este archivo?" : "Delete this file?"}</h2>
            <p className="muted">
              {lang === "es"
                ? `"${deleteTarget.filename}" y su texto extraído se eliminarán de forma permanente. Esta acción no se puede deshacer.`
                : `"${deleteTarget.filename}" and its extracted text will be permanently removed. This cannot be undone.`}
            </p>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setDeleteTarget(null)} disabled={removing === deleteTarget.id}>{t("common.cancel")}</button>
              <button type="button" className="btn btn-danger" onClick={confirmDelete} disabled={removing === deleteTarget.id}>
                {removing === deleteTarget.id ? t("common.working") : t("common.delete")}
              </button>
            </div>
          </div>
        </div>
      )}
      {uploading && (
        <div className="toast" role="status">
          <Upload width={15} height={15} aria-hidden="true" />
          <span>{t("files.uploading", { pct: uploading.pct })} — {uploading.name}</span>
        </div>
      )}
    </div>
  );
}
