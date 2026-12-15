"use client";
import { pageLabel } from "@/lib/page-labels";
import { uiLabel } from "@/lib/ui-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useState } from "react";

interface DevAction { id: string; repo: string; branch?: string | null; command: string; kind: string; status: string; approvalId?: string | null; outputSummary?: string | null; createdAt: string }

export function DevWorkflowPanel() {
  const { lang } = usePrefs();
  const [allowlist, setAllowlist] = useState<Array<{ id: string; command: string; label: string; description: string }>>([]);
  const [actions, setActions] = useState<DevAction[]>([]);
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [command, setCommand] = useState("npm test");
  const [kind, setKind] = useState<"test" | "install" | "push" | "deploy">("test");
  const [diff, setDiff] = useState("");
  const [diffSummary, setDiffSummary] = useState<{ files: Array<{ file: string; added: number; removed: number }>; totalAdded: number; totalRemoved: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/dev");
    const data = await res.json().catch(() => ({}));
    if (res.ok) { setAllowlist(data.allowlist || []); setActions(data.actions || []); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function post(body: unknown) {
    setBusy(true); setError(null); setNotice(null);
    const res = await fetch("/api/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || "Request failed"); return null; }
    return data;
  }

  async function propose(e: React.FormEvent) {
    e.preventDefault();
    const data = await post({ action: "propose", repo, branch: branch || undefined, command, kind });
    if (!data) return;
    setNotice(data.requiresApproval
      ? `High-impact action requires approval — open the Approvals inbox (approval ${String(data.approvalId).slice(-6)}).`
      : "Safe allowlisted command suggested. It can run via the local desktop agent or your CI runner.");
    load();
  }

  async function summarize(e: React.FormEvent) {
    e.preventDefault();
    const data = await post({ action: "diff-summary", diff });
    if (data) setDiffSummary(data.summary);
  }

  return (
    <div className="card">
      <h3>{pageLabel("Developer workflow", lang)}</h3>
      <div className="small muted" style={{ marginBottom: 10 }}>
        {pageLabel("Only predefined allowlisted test commands run without approval. Install, push and deploy always create an exact approval request. Forbidden patterns (shell pipes to sh, sudo, rm -rf, …) are rejected outright.", lang)}{" "}</div>
      <form onSubmit={propose}>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ width: 200 }}><label htmlFor="dev-repo">{pageLabel("Repository", lang)}</label><input id="dev-repo" value={repo} onChange={(e) => setRepo(e.target.value)} required placeholder="owner/repo or path" /></div>
          <div className="field" style={{ width: 140 }}><label htmlFor="dev-branch">{pageLabel("Branch", lang)}</label><input id="dev-branch" value={branch} onChange={(e) => setBranch(e.target.value)} /></div>
          <div className="field" style={{ width: 160 }}><label htmlFor="dev-kind">{pageLabel("Kind", lang)}</label>
            <select id="dev-kind" value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); if (e.target.value === "test") setCommand("npm test"); if (e.target.value === "push") setCommand("git push origin main"); if (e.target.value === "install") setCommand("npm install <package>"); if (e.target.value === "deploy") setCommand("npm run deploy"); }}>
              <option value="test">{uiLabel("test", lang)}</option><option value="install">{uiLabel("install", lang)}</option><option value="push">{uiLabel("push", lang)}</option><option value="deploy">{uiLabel("deploy", lang)}</option>
            </select>
          </div>
          <div className="field grow"><label htmlFor="dev-cmd">{pageLabel("Command", lang)}</label>
            {kind === "test" ? (
              <select id="dev-cmd" value={command} onChange={(e) => setCommand(e.target.value)}>
                {allowlist.map((c) => <option key={c.id} value={c.command}>{c.label} — {c.command}</option>)}
              </select>
            ) : (
              <input id="dev-cmd" value={command} onChange={(e) => setCommand(e.target.value)} required />
            )}
          </div>
          <button className="btn btn-primary" disabled={busy}>{kind === "test" ? "Suggest" : "Request approval"}</button>
        </div>
      </form>
      {error && <div className="banner banner-danger mt-1">{error}</div>}
      {notice && <div className="banner banner-ok mt-1">{notice}</div>}

      {actions.length > 0 && (
        <table className="mt-2">
          <thead><tr><th>{pageLabel("Action", lang)}</th><th>{pageLabel("Kind", lang)}</th><th>{pageLabel("Status", lang)}</th><th>{pageLabel("When", lang)}</th></tr></thead>
          <tbody>
            {actions.slice(0, 8).map((a) => (
              <tr key={a.id}>
                <td className="tiny"><code>{a.command}</code><div className="muted">{a.repo}{a.branch ? ` @ ${a.branch}` : ""}</div></td>
                <td><span className="badge">{uiLabel(a.kind, lang)}</span></td>
                <td><span className={`badge ${a.status === "executed" ? "badge-ok" : a.status === "awaiting_approval" ? "badge-warn" : ""}`}>{uiLabel(a.status, lang)}</span></td>
                <td className="tiny muted nowrap">{new Date(a.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <form onSubmit={summarize} className="mt-2">
        <div className="field"><label htmlFor="dev-diff">{pageLabel("Summarize a unified diff", lang)}</label><textarea id="dev-diff" value={diff} onChange={(e) => setDiff(e.target.value)} placeholder="--- a/file\n+++ b/file\n@@ …" /></div>
        <button className="btn" disabled={busy || !diff.trim()}>{pageLabel("Summarize diff", lang)}</button>
      </form>
      {diffSummary && (
        <div className="small mt-1">
          {diffSummary.files.map((f) => <div key={f.file}><code>{f.file}</code> <span style={{ color: "var(--ok, #15803d)" }}>+{f.added}</span> <span style={{ color: "var(--danger)" }}>-{f.removed}</span></div>)}
          <div className="tiny muted">Total: +{diffSummary.totalAdded} / -{diffSummary.totalRemoved}</div>
        </div>
      )}
    </div>
  );
}
