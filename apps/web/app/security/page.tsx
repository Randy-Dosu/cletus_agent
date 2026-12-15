export const metadata = { title: "Security — Cletus" };

export default function SecurityPage() {
  return (
    <main className="container narrow" style={{ paddingTop: 32 }}>
      <h1>Security Model</h1>
      <div className="card">
        <h3>Controls implemented</h3>
        <ul className="small">
          <li>Server-side authorization on every request; deny by default.</li>
          <li>Owner, trusted-user and agent identities with scoped permissions.</li>
          <li>Single LLM privacy gateway — agents and tools cannot call providers directly.</li>
          <li>Approval bound to an HMAC action hash, actor and expiry; any change requires fresh approval.</li>
          <li>Restricted-secret detection blocks credentials even after an approval attempt.</li>
          <li>Private file storage with signature validation and quarantine; uploads never authorize execution.</li>
          <li>Local agent runs as a standard user inside allowlisted roots with no arbitrary shell.</li>
          <li>Outbound gateway blocks SSRF targets and revalidates redirects.</li>
          <li>Audit events for logins, approvals, tool calls, permission and administrative changes.</li>
        </ul>
      </div>
      <div className="card">
        <h3>Report a vulnerability</h3>
        <p className="small muted">
          Contact the owner through your private channel. Do not include live credentials in reports.
        </p>
      </div>
    </main>
  );
}
