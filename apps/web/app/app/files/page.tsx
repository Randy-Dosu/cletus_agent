"use client";
import { useCallback, useEffect, useState } from "react";

interface FileRow {
  id: string;
  filename: string;
  mime: string;
  size: number;
  kind: string;
  status: string;
  classification: string;
  pageCount: number | null;
  createdAt: string;
  error?: string | null;
}
interface Chunk {
  index: number;
  page: number | null;
  section: string | null;
  text: string;
}
interface Citation {
  filename: string;
  page: number | null;
  section: string | null;
  snippet: string;
}

function fmtSize(n: number) {
  if (n > 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n > 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

export default function FilesPage() {
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<{ file: FileRow; chunks: Chunk[] } | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [approval, setApproval] = useState<{ id: string; purpose: string; provider: string | null; model: string | null; dataSummary: { minimizedPreview: string; classification: string } } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/files");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setFiles(data.files);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const fd = new FormData();
    fd.append("file", f);
    const res = await fetch("/api/files", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    e.target.value = "";
    if (!res.ok) {
      setError(data?.error?.message || "Upload failed");
      return;
    }
    setNotice(data.note || "Uploaded. File is quarantined until you give an instruction.");
    await load();
    openFile(data.file.id);
  }

  async function openFile(id: string) {
    const res = await fetch(`/api/files/${id}`);
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setSelected({ file: data.file, chunks: data.chunks });
      setAnswer(null);
      setSummary(null);
      setCitations([]);
      setApproval(null);
      setQuestion("");
    }
  }

  async function processFile(id: string) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/files/${id}/process`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Parse failed");
      await load();
      return;
    }
    setNotice(`Parsed ${data.pages} page(s) into ${data.chunks} chunk(s). Classification: ${data.classification}.`);
    await load();
    openFile(id);
  }

  async function summarise(fileId: string) {
    setBusy(true);
    setError(null);
    setSummary(null);
    const res = await fetch("/api/files/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "summarize", fileId }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Summarise failed");
      return;
    }
    if (data.status === "approval_required") {
      setApproval(data.approval);
      return;
    }
    setSummary(data.summary);
    setCitations(data.citations || []);
  }

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !question.trim()) return;
    setBusy(true);
    setError(null);
    setAnswer(null);
    const res = await fetch("/api/files/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "ask", question, fileIds: [selected.file.id] }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error?.message || "Question failed");
      return;
    }
    if (data.status === "approval_required") {
      setApproval(data.approval);
      return;
    }
    setAnswer(data.answer);
    setCitations(data.citations || []);
  }

  async function deleteFile(id: string) {
    if (!confirm("Delete this file and its extracted chunks?")) return;
    await fetch(`/api/files/${id}`, { method: "DELETE" });
    setSelected(null);
    await load();
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">Files</div>
          <h1 className="page-title">Files &amp; document library</h1>
          <div className="page-sub">PDF, DOCX, TXT, Markdown, CSV, JSON, ZIP · 10 MB per file · upload does not execute anything.</div>
        </div>
        <label className="btn btn-primary" style={{ cursor: busy ? "not-allowed" : "pointer" }}>
          {busy ? "Working…" : "Upload file"}
          <input type="file" hidden accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json,.zip" onChange={upload} disabled={busy} />
        </label>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="banner banner-ok" style={{ marginBottom: 12 }}>{notice}</div>}

      <div className="card">
        <h3>Your files</h3>
        {!files ? <p className="muted">Loading…</p> : files.length === 0 ? <p className="muted small">No files yet. Upload a document to get started.</p> : (
          <table>
            <thead><tr><th>File</th><th>Type</th><th>Size</th><th>Status</th><th>Class</th><th></th></tr></thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td><strong>{f.filename}</strong><div className="tiny muted">{new Date(f.createdAt).toLocaleString()}{f.pageCount ? ` · ${f.pageCount} page(s)` : ""}</div>{f.error && <div className="tiny" style={{ color: "var(--danger)" }}>{f.error}</div>}</td>
                  <td><span className="badge">{f.kind}</span></td>
                  <td className="tiny">{fmtSize(f.size)}</td>
                  <td><span className={`badge ${f.status === "parsed" ? "badge-ok" : f.status === "failed" ? "badge-danger" : "badge-warn"}`}>{f.status}</span></td>
                  <td><span className="badge">{f.classification}</span></td>
                  <td className="right nowrap">
                    <button className="btn btn-sm" onClick={() => openFile(f.id)}>Open</button>
                    <button className="btn btn-sm btn-danger" onClick={() => deleteFile(f.id)} style={{ marginLeft: 6 }}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <div className="card">
          <div className="row between">
            <h3 className="mb-0">{selected.file.filename}</h3>
            <div className="row">
              {selected.file.status !== "parsed" && (
                <button className="btn btn-sm btn-primary" onClick={() => processFile(selected.file.id)} disabled={busy}>Process (parse)</button>
              )}
              {selected.file.status === "parsed" && (
                <button className="btn btn-sm btn-primary" onClick={() => summarise(selected.file.id)} disabled={busy}>Summarise</button>
              )}
              <button className="btn btn-sm" onClick={() => setSelected(null)}>Close</button>
            </div>
          </div>
          <p className="tiny muted">
            {selected.file.kind} · {fmtSize(selected.file.size)} · classification {selected.file.classification} · {selected.chunks.length} chunk(s)
          </p>

          {approval && (
            <div className="banner banner-warn" style={{ marginBottom: 12 }}>
              <strong>Approval required</strong> — {approval.provider}/{approval.model} ({approval.dataSummary.classification}).
              <div className="tiny" style={{ marginTop: 4 }}>Preview: {approval.dataSummary.minimizedPreview.slice(0, 240)}…</div>
              <div className="mt-1">
                <a href="/app/approvals" className="btn btn-sm btn-ok">Review in Approvals</a>
              </div>
            </div>
          )}

          {selected.file.status === "parsed" && (
            <div className="mt-2">
              <form onSubmit={ask} className="row" style={{ alignItems: "flex-end" }}>
                <div className="grow">
                  <label htmlFor="q">Ask a question about this document</label>
                  <input id="q" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. What does section 2 say about payment terms?" />
                </div>
                <button className="btn btn-primary" disabled={busy || !question.trim()}>Ask</button>
              </form>
              {summary && (
                <div className="banner banner-info mt-2" style={{ whiteSpace: "pre-wrap" }}>
                  <strong>Summary</strong>
                  <div>{summary}</div>
                </div>
              )}
              {answer && (
                <div className="banner banner-info mt-2" style={{ whiteSpace: "pre-wrap" }}>
                  <strong>Answer</strong>
                  <div>{answer}</div>
                </div>
              )}
              {citations.length > 0 && (
                <div className="mt-2">
                  <div className="phase">Citations</div>
                  {citations.map((c, i) => (
                    <div key={i} className="tiny" style={{ marginTop: 6, padding: "6px 10px", background: "var(--panel-2)", borderRadius: 8 }}>
                      <strong>[{c.filename}{c.page != null ? `, p.${c.page}` : c.section ? `, ${c.section}` : ""}]</strong> {c.snippet}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {selected.chunks.length > 0 && (
            <details className="mt-2">
              <summary className="small" style={{ cursor: "pointer" }}>Extracted text ({selected.chunks.length} chunks)</summary>
              <div style={{ maxHeight: 300, overflowY: "auto", marginTop: 8 }}>
                {selected.chunks.map((c) => (
                  <div key={c.index} className="tiny" style={{ marginBottom: 8 }}>
                    <span className="badge">{c.page != null ? `p.${c.page}` : c.section || `#${c.index}`}</span>{" "}
                    <span style={{ whiteSpace: "pre-wrap" }}>{c.text.slice(0, 500)}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
