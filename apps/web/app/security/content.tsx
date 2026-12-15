"use client";
import { PrefsProvider, usePrefs } from "@/components/Prefs";
import { pageLabel } from "@/lib/page-labels";

function Content() {
  const { lang } = usePrefs();
  return (
    <main className="container narrow" style={{ paddingTop: 32 }}>
      <h1>{pageLabel("Security Model", lang)}</h1>
      <div className="card">
        <h3>{pageLabel("Controls implemented", lang)}</h3>
        <ul className="small">
          <li>{pageLabel("Server-side authorization on every request; deny by default.", lang)}</li>
          <li>{pageLabel("Owner, trusted-user and agent identities with scoped permissions.", lang)}</li>
          <li>{pageLabel("Single LLM privacy gateway — agents and tools cannot call providers directly.", lang)}</li>
          <li>{pageLabel("Approval bound to an HMAC action hash, actor and expiry; any change requires fresh approval.", lang)}</li>
          <li>{pageLabel("Restricted-secret detection blocks credentials even after an approval attempt.", lang)}</li>
          <li>{pageLabel("Private file storage with signature validation and quarantine; uploads never authorize execution.", lang)}</li>
          <li>{pageLabel("Local agent runs as a standard user inside allowlisted roots with no arbitrary shell.", lang)}</li>
          <li>{pageLabel("Outbound gateway blocks SSRF targets and revalidates redirects.", lang)}</li>
          <li>{pageLabel("Audit events for logins, approvals, tool calls, permission and administrative changes.", lang)}</li>
        </ul>
      </div>
      <div className="card">
        <h3>{pageLabel("Report a vulnerability", lang)}</h3>
        <p className="small muted">
          {pageLabel("Contact the owner through your private channel. Do not include live credentials in reports.", lang)}{" "}</p>
      </div>
    </main>
  );
}

export function PublicContent() { return <PrefsProvider><Content /></PrefsProvider>; }
