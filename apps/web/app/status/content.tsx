"use client";
import { PrefsProvider, usePrefs } from "@/components/Prefs";
import { pageLabel } from "@/lib/page-labels";

interface Health { mode: string; demo: boolean; hasSupabase: boolean; hasAppSecret: boolean }

function StatusContent({ h }: { h: Health }) {
  const { lang } = usePrefs();
  return (
    <main className="container narrow" style={{ paddingTop: 32 }}>
      <h1>{pageLabel("System Status", lang)}</h1>
      <div className="card">
        <table>
          <tbody>
            <tr><th>{pageLabel("Mode", lang)}</th><td><span className={`badge ${h.demo ? "badge-warn" : "badge-ok"}`}>{pageLabel(h.mode, lang)}</span></td></tr>
            <tr><th>{pageLabel("Data store", lang)}</th><td>{pageLabel(h.hasSupabase ? "Supabase (cloud)" : "Local JSON store (.data/)", lang)}</td></tr>
            <tr><th>{pageLabel("LLM provider", lang)}</th><td>{pageLabel(h.demo ? "Offline deterministic provider" : "Configured provider via privacy gateway", lang)}</td></tr>
            <tr><th>{pageLabel("App secret", lang)}</th><td>{pageLabel(h.hasAppSecret ? "Configured" : "Demo fallback in use", lang)}</td></tr>
          </tbody>
        </table>
      </div>
    </main>
  );
}

export function PublicStatus({ h }: { h: Health }) {
  return <PrefsProvider><StatusContent h={h} /></PrefsProvider>;
}
