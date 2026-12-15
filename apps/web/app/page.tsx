import Link from "next/link";

export default function LandingPage() {
  return (
    <main className="container" style={{ paddingTop: 40 }}>
      <div className="row between" style={{ marginBottom: 28 }}>
        <div>
          <div className="phase">Cletus v1.0.0</div>
          <h1 style={{ fontSize: "2.2rem", margin: "6px 0 4px" }}>Your permission-governed personal AI assistant</h1>
          <p className="muted" style={{ maxWidth: 640 }}>
            Chat, plan multi-step work, process documents, keep tasks and reminders, connect approved calendars,
            and operate a Windows device through a scoped local agent — with every external disclosure and consequential action gated.
          </p>
        </div>
        <div className="row">
          <Link href="/login" className="btn btn-primary">Sign in</Link>
          <Link href="/app" className="btn">Open workspace</Link>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <h3>Private by default</h3>
          <p className="muted small">
            Public content may go to an approved model automatically. Private/sensitive content pauses for an exact-request
            approval naming provider, model, purpose, data categories and a minimised preview. Restricted secrets (keys, passwords, tokens) are
            blocked even if you approve.
          </p>
        </div>
        <div className="card">
          <h3>Transparent plans and audit</h3>
          <p className="muted small">
            Every multi-step task shows its plan, steps, risks, approvals and verified outcome. Audit events record
            actor, action, policy decision and result without logging secrets.
          </p>
        </div>
        <div className="card">
          <h3>Owner authority</h3>
          <p className="muted small">
            The owner invites trusted users with granular permissions and shared projects. Trusted users never see private
            conversations, memory, files or voice assets. Emergency stop halts automations.
          </p>
        </div>
        <div className="card">
          <h3>English and Spanish</h3>
          <p className="muted small">Interface and assistant responses in English and Spanish, switchable at any time.</p>
        </div>
      </div>
    </main>
  );
}
