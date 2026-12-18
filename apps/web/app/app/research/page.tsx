"use client";
import { useState } from "react";
import { ArrowUpRight, Search, Sparkles } from "lucide-react";
import { usePrefs } from "@/components/Prefs";
import { ChatAnswer } from "@/components/ChatAnswer";
import "./research.css";

interface Source { id: string; finalUrl: string; title: string; domain: string }
interface Blocked { url: string; reason: string }
interface Injection { url: string; suspicious: boolean }
interface Result { summary?: string; sources: Source[]; blocked: Blocked[]; injection: Injection[]; answer: string | null; discovery?: string }

export default function ResearchPage() {
  const { lang } = usePrefs();
  const es = lang === "es";
  const [query, setQuery] = useState("");
  const [urls, setUrls] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setResult(null);
    try {
      const res = await fetch("/api/research", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ query, urls: urls.split(/\s+|,/).map((s) => s.trim()).filter(Boolean), summarize: true, language: lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || (es ? "No se pudo completar la investigación." : "Research could not be completed."));
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : (es ? "No se pudo conectar. Inténtalo de nuevo." : "Could not connect. Please try again."));
    } finally { setBusy(false); }
  }

  return (
    <div className="page research-page">
      <header className="research-heading">
        <div className="phase">{es ? "INVESTIGACIÓN" : "RESEARCH"}</div>
        <h1>{es ? "Explora un poco más" : "Explore a little deeper"}<span>.</span></h1>
        <p>{es ? "Haz una pregunta y obtén una respuesta detallada con fuentes." : "Ask a question and get a thoughtful, sourced answer."}</p>
      </header>
      <form className="card research-form" onSubmit={run}>
        <label htmlFor="research-question">{es ? "¿Qué quieres investigar?" : "What would you like to explore?"}</label>
        <textarea id="research-question" value={query} onChange={(e) => setQuery(e.target.value)} required rows={3} placeholder={es ? "Escribe tu pregunta aquí…" : "Ask a question or explore a topic…"} />
        <details className="research-options">
          <summary>{es ? "Añadir tus propias fuentes" : "Add your own sources"}</summary>
          <label htmlFor="research-urls">{es ? "Hasta 5 URL, una por línea" : "Up to 5 URLs, one per line"}</label>
          <textarea id="research-urls" value={urls} onChange={(e) => setUrls(e.target.value)} rows={3} placeholder="https://example.com/article" />
        </details>
        <div className="research-form-footer">
          <p>{es ? "Buscamos en Wikipedia o en la web si no hay fuentes disponibles. La pregunta y los extractos pueden enviarse a proveedores externos; no incluyas información privada." : "We search Wikipedia, or the web if no sources are available. Your question and excerpts may be sent to external providers; don’t include private information."}</p>
          <button className="btn btn-primary research-submit" disabled={busy || !query.trim()}><Search size={16} aria-hidden="true" />{busy ? (es ? "Investigando…" : "Researching…") : (es ? "Investigar" : "Research")}</button>
        </div>
      </form>
      {busy && <p className="research-progress" role="status"><Sparkles size={16} aria-hidden="true" /> {es ? "Buscando fuentes y profundizando en la respuesta…" : "Finding sources and looking a little deeper…"}</p>}
      {error && <div className="banner banner-danger research-feedback" role="alert">{error}</div>}
      {result && <div className="research-results">
        {result.answer ? <section className="card research-answer"><div className="research-section-label"><Sparkles size={15} aria-hidden="true" /> {es ? "TU RESPUESTA" : "YOUR ANSWER"}</div><ChatAnswer content={result.answer} /></section>
          : <div className="card research-empty">{es ? "No encontramos fuentes que pudiéramos consultar. Prueba otra pregunta o añade tus propias URL." : (result.summary || "We couldn’t retrieve any sources. Try another question or add your own URLs.")}</div>}
        {result.sources.length > 0 && <section className="card research-sources"><h2>{es ? "Fuentes" : "Sources"} <span>{result.sources.length}</span></h2>
          {result.sources.map((source, i) => <div className="research-source" key={source.id}>
            <span className="research-source-number">{i + 1}</span><div><a href={source.finalUrl} target="_blank" rel="noreferrer">{source.title} <ArrowUpRight size={14} aria-hidden="true" /></a><p>{source.domain}</p>
              {result.injection.some((x) => x.url === source.finalUrl && x.suspicious) && <p className="research-warning">{es ? "Esta fuente contiene instrucciones sospechosas; verifica su contenido." : "This source contains suspicious instructions; verify its content."}</p>}
            </div></div>)}
        </section>}
        {result.blocked.length > 0 && <details className="research-blocked"><summary>{es ? "Algunas fuentes no estaban disponibles" : "Some sources couldn’t be accessed"} ({result.blocked.length})</summary><ul>{result.blocked.map((b, i) => <li key={i}><strong>{b.url}</strong> — {b.reason}</li>)}</ul></details>}
      </div>}
    </div>
  );
}
