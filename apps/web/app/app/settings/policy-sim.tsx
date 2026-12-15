"use client";
import { useState } from "react";

interface Sim {
  provider: string; classification: string; categories: string[]; restrictedSecretBlocked: boolean;
  piiFound: Array<{ type: string }>; wouldMinimise: boolean; minimisedPreview: string; redactions: number;
  providerAllowed: boolean; allowedProviders: string[];
  budget: { monthlyBudgetUsd: number; spentUsd: number; exhausted: boolean };
  wouldRequireApproval: boolean; decision: string; reasons: string[];
}

export function PolicySimulator() {
  const [text, setText] = useState("");
  const [provider, setProvider] = useState("");
  const [sim, setSim] = useState<Sim | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setSim(null);
    const res = await fetch("/api/policy/simulate", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, provider: provider || null, purpose: "simulation" }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || "Simulation failed"); return; }
    setSim(data.simulation);
  }

  const tone = sim?.decision === "auto_allowed" ? "badge-ok" : sim?.decision === "blocked" ? "badge-danger" : "badge-warn";

  return (
    <div className="card">
      <h3>Policy dry-run</h3>
      <div className="small muted" style={{ marginBottom: 10 }}>
        Paste any text to see exactly what the privacy gateway would do — secret scan, classification, PII minimisation, provider allowlist, budget and whether an approval would be required. Nothing is sent to any model.
      </div>
      <form onSubmit={run}>
        <div className="field"><label htmlFor="sim-text">Text</label>
          <textarea id="sim-text" value={text} onChange={(e) => setText(e.target.value)} required placeholder="Paste a draft message, document excerpt or prompt…" />
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ width: 180 }}><label htmlFor="sim-prov">Provider (optional)</label>
            <select id="sim-prov" value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option value="">default</option><option value="offline">offline</option><option value="openai">openai</option><option value="anthropic">anthropic</option><option value="openrouter">openrouter</option>
            </select>
          </div>
          <button className="btn btn-primary" disabled={busy}>Simulate</button>
        </div>
      </form>
      {error && <div className="banner banner-danger mt-1">{error}</div>}
      {sim && (
        <div className="mt-2">
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <span className={`badge ${tone}`}>{sim.decision.replace("_", " ")}</span>
            <span className="badge">classification: {sim.classification}</span>
            <span className="badge">provider: {sim.provider}</span>
            {sim.restrictedSecretBlocked && <span className="badge badge-danger">restricted secret blocked</span>}
            {sim.wouldRequireApproval && <span className="badge badge-warn">would need approval</span>}
            {sim.wouldMinimise && <span className="badge badge-warn">PII would be redacted</span>}
            {sim.budget.exhausted && <span className="badge badge-danger">budget exhausted</span>}
          </div>
          {sim.categories.length > 0 && <div className="tiny muted mt-1">Categories: {sim.categories.join(", ")}</div>}
          {sim.piiFound.length > 0 && <div className="tiny muted">PII detected: {sim.piiFound.map((p) => p.type).join(", ")} ({sim.redactions} redaction{sim.redactions === 1 ? "" : "s"})</div>}
          <div className="tiny muted">Budget: ${sim.budget.spentUsd.toFixed(4)} / ${sim.budget.monthlyBudgetUsd.toFixed(2)} · Allowed providers: {sim.allowedProviders.join(", ") || "none"}</div>
          {sim.wouldMinimise && <div className="mt-1"><div className="tiny muted">Minimised preview:</div><pre className="code-block tiny" style={{ whiteSpace: "pre-wrap" }}>{sim.minimisedPreview}</pre></div>}
          <ul className="small muted" style={{ margin: "8px 0 0 18px" }}>{sim.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
