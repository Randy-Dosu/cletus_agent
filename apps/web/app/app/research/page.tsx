"use client";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";
import { useState } from "react";

interface Source { id: string; url: string; finalUrl: string; title: string; domain: string; retrievedAt: string; excerpt: string; status: number }
interface Blocked { url: string; reason: string }
interface Injection { url: string; suspicious: boolean; signals: string[] }

export default function ResearchPage() {
  const { lang } = usePrefs();
  const [query, setQuery] = useState("");
  const [urls, setUrls] = useState("");
  const [summarize, setSummarize] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ sources: Source[]; blocked: Blocked[]; injection: Injection[]; summary: string; answer: string | null; approvalRequired: boolean; approvalId?: string } | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    const urlList = urls.split(/\s+|,/).map((s) => s.trim()).filter(Boolean);
    const res = await fetch("/api/research", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query, urls: urlList, summarize }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || pageLabel("Research failed", lang)); return; }
    setResult(data);
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Research", lang)}</div>
          <h1 className="page-title">{pageLabel("Web research", lang)}</h1>
          <div className="page-sub">{pageLabel("Fetch pages you choose through the outbound gateway with SSRF protection, robots.txt checks, rate limits and citations. Page content is treated as untrusted data and isolated from instructions.", lang)}</div>
        </div>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="card">
        <h3>{pageLabel("New research", lang)}</h3>
        <form onSubmit={run}>
          <div className="field"><label htmlFor="rq">{pageLabel("Question or topic", lang)}</label><input id="rq" value={query} onChange={(e) => setQuery(e.target.value)} required placeholder="e.g. Compare Supabase vs self-hosted Postgres RLS options" /></div>
          <div className="field">
            <label htmlFor="ru">{pageLabel("Source URLs (one per line — up to 5)", lang)}</label>
            <textarea id="ru" value={urls} onChange={(e) => setUrls(e.target.value)} placeholder={"https://example.com/article\nhttps://docs.example.org/guide"} />
          </div>
          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 400, marginBottom: 10 }}>
            <input type="checkbox" checked={summarize} onChange={(e) => setSummarize(e.target.checked)} style={{ width: "auto" }} />
            {pageLabel("Also ask the assistant to summarize (external model use requires approval in the inbox)", lang)}{" "}</label>
          <button className="btn btn-primary" disabled={busy}>{busy ? pageLabel("Fetching…", lang) : pageLabel("Fetch & extract", lang)}</button>
          <div className="tiny muted mt-1">{pageLabel("Blocked automatically: localhost, private/link-local/metadata IPs, non-http(s) schemes, embedded credentials, internal hostnames, oversized or slow responses. Redirects are revalidated against the same rules.", lang)}</div>
        </form>
      </div>

      {result && (
        <>
          {result.approvalRequired && (
            <div className="banner banner-warn" style={{ marginBottom: 12 }}>
              {pageLabel("Summary requires external model disclosure.", lang)}{" "}<a href="/app/approvals">{pageLabel("Review the approval request", lang)}</a> {pageLabel("to continue (approval", lang)} {result.approvalId?.slice(-6)}).
            </div>
          )}
          {result.answer && (
            <div className="card">
              <h3>{pageLabel("Summary", lang)}</h3>
              <div style={{ whiteSpace: "pre-wrap" }}>{result.answer}</div>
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
