"use client";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";
import { ChatAnswer } from "@/components/ChatAnswer";
import { ApprovalCard, type PendingApprovalView } from "@/components/ApprovalCard";
import { useState } from "react";

interface Source { id: string; url: string; finalUrl: string; title: string; domain: string; retrievedAt: string; excerpt: string; status: number }
interface Blocked { url: string; reason: string }
interface Injection { url: string; suspicious: boolean; signals: string[] }

export default function ResearchPage() {
  const { lang } = usePrefs();
  const [query, setQuery] = useState("");
  const [urls, setUrls] = useState("");
  const [summarize, setSummarize] = useState(true);
  const [approval, setApproval] = useState<PendingApprovalView | null>(null);
  const [approved, setApproved] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ sources: Source[]; blocked: Blocked[]; injection: Injection[]; summary: string; answer: string | null; approvalRequired: boolean; approvalId?: string } | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    setApproval(null);
    setApproved(false);
    setApprovalError(null);
    const urlList = urls.split(/\s+|,/).map((s) => s.trim()).filter(Boolean);
    try {
    const res = await fetch("/api/research", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query, urls: urlList, summarize, language: lang }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || pageLabel("Research failed", lang)); return; }
    setResult(data);
    if (data.approvalRequired && data.approvalId) {
      const approvalRes = await fetch(`/api/approvals/${data.approvalId}`);
      const approvalData = await approvalRes.json().catch(() => ({}));
      if (approvalRes.ok && approvalData.approval) setApproval(approvalData.approval);
      else setApprovalError(lang === "es" ? "No se pudo cargar la solicitud de aprobación." : "Could not load the approval request.");
    }
    } catch {
      setError(lang === "es" ? "No se pudo conectar. Inténtalo de nuevo." : "Could not connect. Please try again.");
    } finally { setBusy(false); }
  }

  async function decideApproval(action: "approve" | "reject") {
    if (!approval) return;
    setBusy(true);
    setApprovalError(null);
    try {
      if (!approved) {
        const res = await fetch(`/api/approvals/${approval.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message || "Approval failed");
        if (action === "approve") setApproved(true);
      } else if (action === "reject") {
        setApproval(null);
        setResult((prev) => prev ? { ...prev, approvalRequired: false } : prev);
        return;
      }
      if (action === "approve") {
        const execute = await fetch(`/api/approvals/${approval.id}/execute`, { method: "POST" });
        const output = await execute.json().catch(() => ({}));
        if (!execute.ok) throw new Error(output?.error?.message || "Execution failed");
        setResult((prev) => prev ? { ...prev, answer: output.answer, approvalRequired: false } : prev);
      } else setResult((prev) => prev ? { ...prev, approvalRequired: false } : prev);
      setApproval(null);
    } catch (err) { setApprovalError(err instanceof Error ? err.message : "Request failed"); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Research", lang)}</div>
          <h1 className="page-title">{pageLabel("Web research", lang)}</h1>
          <div className="page-sub">{lang === "es" ? "Busca artículos en Wikipedia o proporciona tus propias fuentes para obtener una respuesta con citas." : "Search Wikipedia or provide your own sources for a cited answer."}</div>
        </div>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="card">
        <h3>{pageLabel("New research", lang)}</h3>
        <form onSubmit={run}>
          <div className="field"><label htmlFor="rq">{pageLabel("Question or topic", lang)}</label><input id="rq" value={query} onChange={(e) => setQuery(e.target.value)} required placeholder="e.g. Compare Supabase vs self-hosted Postgres RLS options" /></div>
          <div className="field">
            <label htmlFor="ru">{lang === "es" ? "URL de fuentes opcionales (una por línea, hasta 5)" : "Optional source URLs (one per line, up to 5)"}</label>
            <textarea id="ru" value={urls} onChange={(e) => setUrls(e.target.value)} placeholder={"https://example.com/article\nhttps://docs.example.org/guide"} />
          </div>
          <p className="tiny muted">{lang === "es" ? "Si no proporcionas URL, tu pregunta se envía a Wikipedia para buscar artículos. No incluyas información privada." : "If you leave URLs blank, your question is sent to Wikipedia to find articles. Do not include private information."}</p>
          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 400, marginBottom: 10 }}>
            <input type="checkbox" checked={summarize} onChange={(e) => setSummarize(e.target.checked)} style={{ width: "auto" }} />
            {lang === "es" ? "Crear una respuesta con citas (el proveedor de IA puede requerir aprobación)" : "Create a cited answer (AI provider may require approval)"}{" "}</label>
          <button className="btn btn-primary" disabled={busy}>{busy ? pageLabel("Fetching…", lang) : (lang === "es" ? "Investigar" : "Research")}</button>
        </form>
      </div>

      {result && (
        <>
          {result.approvalRequired && approval && <ApprovalCard approval={approval} busy={busy} error={approvalError} onSend={() => decideApproval("approve")} onDecline={() => decideApproval("reject")} />}
          {result.approvalRequired && !approval && <div className="banner banner-warn">{approvalError || (lang === "es" ? "Se requiere aprobación." : "Approval required.")} <a href="/app/approvals">{lang === "es" ? "Abrir aprobaciones" : "Open approvals"}</a></div>}
          {result.answer && (
            <div className="card">
              <h3>{pageLabel("Summary", lang)}</h3>
              <ChatAnswer content={result.answer} />
            </div>
          )}
          <div className="card">
            <h3>{pageLabel("Sources", lang)} ({result.sources.length})</h3>
            {result.sources.length === 0 ? <p className="muted small">{pageLabel("No sources retrieved.", lang)}</p> : result.sources.map((s, i) => (
              <div key={s.id} className="card" style={{ background: "var(--surface-2, #f8fafc)" }}>
                <div className="row between">
                  <strong>[{i + 1}] {s.title}</strong>
                  <span className="badge">{s.domain}</span>
                </div>
                <div className="tiny muted"><a href={s.finalUrl} target="_blank" rel="noreferrer">{s.finalUrl}</a> · {pageLabel("retrieved", lang)} {new Date(s.retrievedAt).toLocaleString()} · {pageLabel("status", lang)} {s.status}</div>
                <div className="small" style={{ marginTop: 6 }}>{s.excerpt.slice(0, 400)}…</div>
                {result.injection.find((x) => x.url === s.finalUrl)?.suspicious && (
                  <div className="tiny" style={{ color: "var(--danger)", marginTop: 4 }}>
                    {pageLabel("Prompt-injection signals detected (", lang)}{result.injection.find((x) => x.url === s.finalUrl)?.signals.join(", ")}{pageLabel("). Content was wrapped as untrusted data and no instructions were executed.", lang)}{" "}</div>
                )}
              </div>
            ))}
          </div>
          {result.blocked.length > 0 && (
            <div className="card">
              <h3>{pageLabel("Blocked or unreachable", lang)}</h3>
              <table><thead><tr><th>{pageLabel("URL", lang)}</th><th>{pageLabel("Reason", lang)}</th></tr></thead>
                <tbody>{result.blocked.map((b, i) => <tr key={i}><td className="tiny">{b.url}</td><td className="tiny muted">{b.reason}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
