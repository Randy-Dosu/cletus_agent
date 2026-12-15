export const dynamic = "force-dynamic";

async function getHealth() {
  const cfg = (await import("@/lib/env")).getConfig();
  return { mode: cfg.mode, demo: cfg.demo, hasSupabase: cfg.hasSupabase, hasAppSecret: cfg.hasAppSecret };
}

export default async function StatusPage() {
  const h = await getHealth();
  return (
    <main className="container narrow" style={{ paddingTop: 32 }}>
      <h1>System Status</h1>
      <div className="card">
        <table>
          <tbody>
            <tr><th>Mode</th><td><span className={`badge ${h.demo ? "badge-warn" : "badge-ok"}`}>{h.mode}</span></td></tr>
            <tr><th>Data store</th><td>{h.hasSupabase ? "Supabase (cloud)" : "Local JSON store (.data/)"}</td></tr>
            <tr><th>LLM provider</th><td>{h.demo ? "Offline deterministic provider" : "Configured provider via privacy gateway"}</td></tr>
            <tr><th>App secret</th><td>{h.hasAppSecret ? "Configured" : "Demo fallback in use"}</td></tr>
          </tbody>
        </table>
      </div>
    </main>
  );
}
