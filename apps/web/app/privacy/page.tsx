export const metadata = { title: "Privacy Notice — Cletus" };

export default function PrivacyPage() {
  return (
    <main className="container narrow" style={{ paddingTop: 32 }}>
      <h1>Privacy Notice</h1>
      <p className="muted small">Last updated: 2026-12-15. This notice describes how Cletus handles data in the current build.</p>

      <div className="card">
        <h3>What Cletus stores</h3>
        <ul className="small">
          <li>Account profile, language and timezone preferences.</li>
          <li>Conversations and messages you create (private to you by default).</li>
          <li>Files you upload and text extracted from them (private bucket).</li>
          <li>Tasks, reminders, memory items you approve, and audit events (metadata, no secret payloads).</li>
          <li>Integration tokens (encrypted server-side) and device registrations for the local agent.</li>
        </ul>
      </div>
      <div className="card">
        <h3>External processing (approve_sensitive)</h3>
        <p className="small">
          Content classified as public/non-sensitive may be sent automatically to an owner-approved model provider.
          Private or sensitive content is never sent without an explicit, one-time approval bound to provider, model,
          purpose, exact content preview and expiry. Passwords, API keys, tokens, cookies and private keys are blocked
          and never sent, even with approval. Unknown content is treated as sensitive.
        </p>
        <p className="small muted">
          Content sent to an external provider leaves Cletus-controlled infrastructure and is processed under that
          provider&apos;s policies and contractual settings. Cletus governs what it sends but cannot guarantee provider
          handling beyond documented commitments.
        </p>
      </div>
      <div className="card">
        <h3>Your controls</h3>
        <p className="small">
          Export and delete conversations, files, memory items, transcripts and voice assets. Revoke devices and
          integrations at any time. An emergency stop halts automations and LLM disclosure. Demo mode stores everything
          locally in this process&apos;s <code>.data/</code> directory; cloud mode stores data in your configured
          Supabase project.
        </p>
      </div>
    </main>
  );
}
