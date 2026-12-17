"use client";
import { PrefsProvider, usePrefs } from "@/components/Prefs";
import { pageLabel } from "@/lib/page-labels";

function Content() {
  const { lang } = usePrefs();
  return (
    <main className="container narrow" style={{ paddingTop: 32 }}>
      <h1>{pageLabel("Privacy Notice", lang)}</h1>
      <p className="muted small">{pageLabel("Last updated: 2026-12-15. This notice describes how Cletus handles data in the current build.", lang)}</p>

      <div className="card">
        <h3>{pageLabel("What Cletus stores", lang)}</h3>
        <ul className="small">
          <li>{pageLabel("Account profile, language and timezone preferences.", lang)}</li>
          <li>{pageLabel("Conversations and messages you create (private to you by default).", lang)}</li>
          <li>{pageLabel("Files you upload and text extracted from them (private bucket).", lang)}</li>
          <li>{pageLabel("Tasks, reminders, memory items you approve, and audit events (metadata, no secret payloads).", lang)}</li>
          <li>{pageLabel("Integration tokens (encrypted server-side) and device registrations for the local agent.", lang)}</li>
        </ul>
      </div>
      <div className="card">
        <h3>{pageLabel("External processing", lang)}</h3>
        <p className="small">
          {pageLabel("AI requests, including chat, research and study materials, may be sent to your configured external AI provider without per-request approval. External actions such as sending email still require approval. Detected passwords, API keys, tokens, cookies and private keys are blocked. Personal information may be redacted before sending.", lang)}{" "}</p>
        <p className="small muted">
          {pageLabel("Content sent to an external provider leaves Cletus-controlled infrastructure and is processed under that provider&apos;s policies and contractual settings. Cletus governs what it sends but cannot guarantee provider handling beyond documented commitments.", lang)}{" "}</p>
      </div>
      <div className="card">
        <h3>{pageLabel("Your controls", lang)}</h3>
        <p className="small">
          {pageLabel("Export and delete conversations, files, memory items, transcripts and voice assets. Revoke devices and integrations at any time. An emergency stop halts automations and LLM disclosure. Demo mode stores everything locally in this process&apos;s", lang)}{" "}<code>.data/</code> {pageLabel("directory; cloud mode stores data in your configured Supabase project.", lang)}{" "}</p>
      </div>
    </main>
  );
}

export function PublicContent() { return <PrefsProvider><Content /></PrefsProvider>; }
