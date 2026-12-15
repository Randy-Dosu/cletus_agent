"use client";
import { uiLabel } from "@/lib/ui-labels";
import { pageLabel } from "@/lib/page-labels";
import { usePrefs } from "@/components/Prefs";
import { useState } from "react";

interface Sim {
  provider: string; classification: string; categories: string[]; restrictedSecretBlocked: boolean;
  piiFound: Array<{ type: string }>; wouldMinimise: boolean; minimisedPreview: string; redactions: number;
  providerAllowed: boolean; allowedProviders: string[];
  budget: { monthlyBudgetUsd: number; spentUsd: number; exhausted: boolean };
  wouldRequireApproval: boolean; decision: string; reasons: string[];
}

export function PolicySimulator() {
  const { lang } = usePrefs();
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
      <h3>{pageLabel("Policy dry-run", lang)}</h3>
      <div className="small muted" style={{ marginBottom: 10 }}>
        {pageLabel("Paste any text to see exactly what the privacy gateway would do — secret scan, classification, PII minimisation, provider allowlist, budget and whether an approval would be required. Nothing is sent to any model.", lang)}{" "}</div>
      <form onSubmit={run}>
        <div className="field"><label htmlFor="sim-text">{pageLabel("Text", lang)}</label>
          <textarea id="sim-text" value={text} onChange={(e) => setText(e.target.value)} required placeholder="Paste a draft message, document excerpt or prompt…" />
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ width: 180 }}><label htmlFor="sim-prov">{pageLabel("Provider (optional)", lang)}</label>
            <select id="sim-prov" value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option value="">default</option><option value="offline">offline</option><option value="openai">openai</option><option value="anthropic">anthropic</option><option value="openrouter">openrouter</option>
            </select>
          </div>
          <button className="btn btn-primary" disabled={busy}>{pageLabel("Simulate", lang)}</button>
        </div>
      </form>
      {error && <div className="banner banner-danger mt-1">{error}</div>}
      {sim && (
        <div className="mt-2">
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <span className={`badge ${tone}`}>{uiLabel(sim.decision, lang)}</span>
            <span className="badge">{pageLabel("classification:", lang)}{" "}{uiLabel(sim.classification, lang)}</span>
            <span className="badge">{pageLabel("provider:", lang)}{" "}{sim.provider}</span>
            {sim.restrictedSecretBlocked && <span className="badge badge-danger">{pageLabel("restricted secret blocked", lang)}</span>}
            {sim.wouldRequireApproval && <span className="badge badge-warn">{pageLabel("would need approval", lang)}</span>}
            {sim.wouldMinimise && <span className="badge badge-warn">{pageLabel("PII would be redacted", lang)}</span>}
            {sim.budget.exhausted && <span className="badge badge-danger">{pageLabel("budget exhausted", lang)}</span>}
          </div>
          {sim.categories.length > 0 && <div className="tiny muted mt-1">{pageLabel("Categories:", lang)}{" "}{sim.categories.map((c) => uiLabel(c, lang)).join(", ")}</div>}
          {sim.piiFound.length > 0 && <div className="tiny muted">{pageLabel("PII detected:", lang)}{" "}{sim.piiFound.map((p) => uiLabel(p.type, lang)).join(", ")} ({sim.redactions} {pageLabel("redactions", lang)})</div>}
          <div className="tiny muted">{pageLabel("Budget", lang)}: ${sim.budget.spentUsd.toFixed(4)} / ${sim.budget.monthlyBudgetUsd.toFixed(2)} · {pageLabel("Allowed providers:", lang)} {sim.allowedProviders.join(", ") || "none"}</div>
          {sim.wouldMinimise && <div className="mt-1"><div className="tiny muted">{pageLabel("Minimised preview:", lang)}</div><pre className="code-block tiny" style={{ whiteSpace: "pre-wrap" }}>{sim.minimisedPreview}</pre></div>}
          <ul className="small muted" style={{ margin: "8px 0 0 18px" }}>{sim.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
