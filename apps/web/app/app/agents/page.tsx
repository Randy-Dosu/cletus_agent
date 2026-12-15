"use client";
import { pageLabel } from "@/lib/page-labels";
import { uiLabel } from "@/lib/ui-labels";
import { usePrefs } from "@/components/Prefs";
import { useCallback, useEffect, useState } from "react";
import { DevWorkflowPanel } from "./dev-panel";

interface Role { role: string; label: string; description: string; defaultScopes: string[]; maxAutonomousRisk: string }
interface AgentRow { id: string; name: string; role: string; scopes: string[]; status: string; lastRunAt?: string | null }
interface RunRow { id: string; role: string; goal: string; status: string; effectiveScopes: string[]; deniedScopes: string[]; refusalReason?: string | null; createdAt: string }
interface TemplateRow { id: string; name: string; description: string; category?: string; builtin?: boolean; budget: { timeBudgetSeconds: number; maxSteps: number; maxLlmSteps: number } }
interface WorkflowRunRow { id: string; templateId: string; goal: string; status: string; stepsCompleted: number; llmStepsUsed: number; updatedAt: string }
interface ReviewRow { id: string; title: string; status: string; reviewStatus?: string; reviewerId?: string }
interface ReportRow { id: string; title: string; question: string; confidence: string; markdown: string; createdAt: string }

export default function AgentsPage() {
  const { lang } = usePrefs();
  const [roles, setRoles] = useState<Role[]>([]);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [wfRuns, setWfRuns] = useState<WorkflowRunRow[]>([]);
  const [queue, setQueue] = useState<ReviewRow[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newAgent, setNewAgent] = useState({ name: "", role: "secretary" });
  const [agentGoal, setAgentGoal] = useState("");
  const [agentId, setAgentId] = useState("");
  const [routing, setRouting] = useState<{ role: string; label: string; score: number } | null>(null);

  const [wfForm, setWfForm] = useState({ templateId: "", goal: "" });
  const [dryRun, setDryRun] = useState<{ taskId: string; steps: Array<{ index: number; title: string; kind: string; riskLevel: string; requiresApproval: boolean; checkpoint: boolean }>; notes: string[]; approvalGates: number } | null>(null);

  const [question, setQuestion] = useState("");
  const [reportForm, setReportForm] = useState({ title: "", assumptions: "", options: "", evidence: "", uncertainty: "", recommendation: "", confidence: "low" });

  const load = useCallback(async () => {
    const [a, w, r, rq] = await Promise.all([
      fetch("/api/agents").then((x) => x.json().catch(() => ({}))),
      fetch("/api/workflows").then((x) => x.json().catch(() => ({}))),
      fetch("/api/reports").then((x) => x.json().catch(() => ({}))),
      fetch("/api/review").then((x) => x.json().catch(() => ({}))),
    ]);
    if (a.roles) setRoles(a.roles);
    if (a.agents) { setAgents(a.agents); if (!agentId && a.agents[0]) setAgentId(a.agents[0].id); }
    if (a.runs) setRuns(a.runs);
    if (w.templates) { setTemplates(w.templates); if (!wfForm.templateId && w.templates[0]) setWfForm((f) => ({ ...f, templateId: w.templates[0].id })); }
    if (w.runs) setWfRuns(w.runs);
    if (r.reports) setReports(r.reports);
    if (rq.queue) setQueue(rq.queue);
  }, [agentId, wfForm.templateId]);

  useEffect(() => { load(); }, [load]);

  async function post(url: string, body: unknown, method = "POST") {
    setBusy(true); setError(null); setNotice(null);
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message || pageLabel("Request failed", lang)); return null; }
    return data;
  }

  async function suggestRoute() {
    if (!agentGoal.trim()) return;
    const data = await post("/api/agents", { action: "route", goal: agentGoal });
    if (data?.routing) setRouting(data.routing);
  }

  async function registerAgent(e: React.FormEvent) {
    e.preventDefault();
    const data = await post("/api/agents", { action: "register", name: newAgent.name, role: newAgent.role });
    if (data?.agent) { setNotice(`Agent "${data.agent.name}" registered with ${data.agent.scopes.length} scopes.`); setNewAgent({ name: "", role: newAgent.role }); load(); }
  }

  async function runAgent(e: React.FormEvent) {
    e.preventDefault();
    if (!agentId) return;
    const data = await post("/api/agents", { action: "run", agentId, goal: agentGoal });
    if (data?.run) {
      setNotice(data.run.status === "refused" ? `Refused: ${data.run.refusalReason}` : `Agent run status: ${uiLabel(data.run.status, lang)}.`);
      load();
    }
  }

  async function toggleAgent(a: AgentRow) {
    await post(`/api/agents/${a.id}`, { status: a.status === "active" ? "disabled" : "active" }, "PATCH");
    load();
  }

  async function runWorkflow(e: React.FormEvent, isDry: boolean) {
    e.preventDefault();
    const data = await post("/api/workflows", { templateId: wfForm.templateId, goal: wfForm.goal, dryRun: isDry });
    if (!data) return;
    if (isDry && data.dryRun) {
      setDryRun({ taskId: data.taskId, steps: data.steps, notes: data.notes, approvalGates: data.approvalGates });
      setNotice(pageLabel("Dry run complete — no steps executed. Plan created for inspection.", lang));
      load();
    } else if (data.run) {
      setDryRun(null);
      setNotice(`Workflow status: ${uiLabel(data.run.status, lang)}.`);
      load();
    }
  }

  async function resumeWorkflowRun(id: string) {
    const data = await post(`/api/workflows/${id}`, {});
    if (data) { setNotice(`Workflow resumed → ${uiLabel(data.status, lang)}.`); load(); }
  }

  async function reviewTask(taskId: string, decision: "approved" | "changes_requested") {
    const data = await post("/api/review", { action: "submit", taskId, decision });
    if (data) { setNotice(`Review recorded: ${decision}.`); load(); }
  }

  async function buildReport(e: React.FormEvent) {
    e.preventDefault();
    const options = reportForm.options.split(/\n\s*\n/).filter((b) => b.trim()).map((block) => {
      const [nameLine, ...rest] = block.split("\n");
      const pros: string[] = []; const cons: string[] = [];
      for (const line of rest) {
        if (line.toLowerCase().startsWith("pro:")) pros.push(line.slice(4).trim());
        else if (line.toLowerCase().startsWith("con:")) cons.push(line.slice(4).trim());
      }
      return { name: nameLine.trim(), pros, cons };
    });
    const data = await post("/api/reports", {
      title: reportForm.title || question.slice(0, 80),
      question,
      assumptions: reportForm.assumptions.split("\n").map((s) => s.trim()).filter(Boolean),
      options,
      evidence: reportForm.evidence.split("\n").map((s) => s.trim()).filter(Boolean).map((source) => ({ source })),
      uncertainty: reportForm.uncertainty,
      recommendation: reportForm.recommendation,
      confidence: reportForm.confidence,
    });
    if (data) { setNotice(pageLabel("Decision report saved.", lang)); setQuestion(""); setReportForm({ title: "", assumptions: "", options: "", evidence: "", uncertainty: "", recommendation: "", confidence: "low" }); load(); }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="phase">{pageLabel("Autonomy", lang)}</div>
          <h1 className="page-title">{pageLabel("Agents, workflows &amp; reviews", lang)}</h1>
          <div className="page-sub">{pageLabel("Specialized agents run with the intersection of your scopes and theirs — they can never expand permissions. Workflows support checkpoints, budgets, dry-runs and recovery. High-impact actions always require approval.", lang)}</div>
        </div>
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="banner banner-ok" style={{ marginBottom: 12 }}>{notice}</div>}

      <div className="card">
        <h3>{pageLabel("Run a task with an agent", lang)}</h3>
        <form onSubmit={runAgent}>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div className="field grow"><label htmlFor="ag-goal">{pageLabel("Goal", lang)}</label><input id="ag-goal" value={agentGoal} onChange={(e) => { setAgentGoal(e.target.value); setRouting(null); }} required placeholder="Remind me to renew the domain tomorrow" /></div>
            <div className="field" style={{ width: 220 }}><label htmlFor="ag-agent">{pageLabel("Agent", lang)}</label>
              <select id="ag-agent" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                {agents.filter((a) => a.status === "active").map((a) => <option key={a.id} value={a.id}>{a.name} ({uiLabel(a.role, lang)})</option>)}
              </select>
            </div>
            <button type="button" className="btn" disabled={busy} onClick={suggestRoute}>{pageLabel("Suggest routing", lang)}</button>
            <button className="btn btn-primary" disabled={busy || !agentId}>{pageLabel("Run", lang)}</button>
          </div>
        </form>
        {routing && <div className="small muted mt-1">{pageLabel("Routing suggestion:", lang)}{" "}<strong>{uiLabel(routing.role, lang)}</strong> ({pageLabel("Score", lang)} {routing.score}) — {pageLabel("Pick or create an agent with that role.", lang)}</div>}
        {agents.filter((a) => a.status === "active").length === 0 && <div className="small muted mt-1">{pageLabel("No active agents yet — register one below.", lang)}</div>}
      </div>

      <div className="card">
        <h3>{pageLabel("Register an agent", lang)}</h3>
        <form onSubmit={registerAgent}>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div className="field" style={{ width: 220 }}><label htmlFor="agr-name">{pageLabel("Name", lang)}</label><input id="agr-name" value={newAgent.name} onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })} required /></div>
            <div className="field" style={{ width: 260 }}><label htmlFor="agr-role">{pageLabel("Role", lang)}</label>
              <select id="agr-role" value={newAgent.role} onChange={(e) => setNewAgent({ ...newAgent, role: e.target.value })}>
                {roles.map((r) => <option key={r.role} value={r.role}>{uiLabel(r.role, lang)}</option>)}
              </select>
            </div>
            <button className="btn btn-primary" disabled={busy}>{pageLabel("Register", lang)}</button>
          </div>
        </form>
        {roles.length > 0 && <div className="tiny muted mt-1">{pageLabel(roles.find((r) => r.role === newAgent.role)?.description || "", lang)}</div>}
        {agents.length > 0 && (
          <table className="mt-2">
            <thead><tr><th>{pageLabel("Agent", lang)}</th><th>{pageLabel("Role", lang)}</th><th>{pageLabel("Scopes (max)", lang)}</th><th>{pageLabel("Status", lang)}</th><th></th></tr></thead>
            <tbody>
              {agents.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.name}</strong></td>
                  <td><span className="badge">{uiLabel(a.role, lang)}</span></td>
                  <td className="tiny muted">{a.scopes.map((s) => uiLabel(s, lang)).join(", ")}</td>
                  <td><span className={`badge ${a.status === "active" ? "badge-ok" : ""}`}>{uiLabel(a.status, lang)}</span></td>
                  <td><button className="btn btn-sm" onClick={() => toggleAgent(a)}>{a.status === "active" ? pageLabel("Disable", lang) : pageLabel("Enable", lang)}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {runs.length > 0 && (
        <div className="card">
          <h3>{pageLabel("Recent agent runs", lang)}</h3>
          <table>
            <thead><tr><th>{pageLabel("Goal", lang)}</th><th>{pageLabel("Role", lang)}</th><th>{pageLabel("Status", lang)}</th><th>{pageLabel("Effective scopes", lang)}</th></tr></thead>
            <tbody>
              {runs.slice(0, 8).map((r) => (
                <tr key={r.id}>
                  <td className="small">{r.goal.slice(0, 80)}{r.refusalReason && <div className="tiny" style={{ color: "var(--danger)" }}>{r.refusalReason}</div>}</td>
                  <td><span className="badge">{uiLabel(r.role, lang)}</span></td>
                  <td><span className={`badge ${r.status === "completed" ? "badge-ok" : r.status === "refused" || r.status === "failed" ? "badge-danger" : "badge-warn"}`}>{uiLabel(r.status, lang)}</span></td>
                  <td className="tiny muted">{r.effectiveScopes.map((s) => uiLabel(s, lang)).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <h3>{pageLabel("Workflows", lang)}</h3>
        <form onSubmit={(e) => runWorkflow(e, false)}>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div className="field" style={{ width: 260 }}><label htmlFor="wf-tpl">{pageLabel("Template", lang)}</label>
              <select id="wf-tpl" value={wfForm.templateId} onChange={(e) => setWfForm({ ...wfForm, templateId: e.target.value })}>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.builtin ? "" : pageLabel(" (custom)", lang)}</option>)}
              </select>
            </div>
            <div className="field grow"><label htmlFor="wf-goal">{pageLabel("Goal", lang)}</label><input id="wf-goal" value={wfForm.goal} onChange={(e) => setWfForm({ ...wfForm, goal: e.target.value })} required placeholder="Prepare a decision on the Q1 budget" /></div>
            <button type="submit" className="btn btn-primary" disabled={busy}>{pageLabel("Start", lang)}</button>
            <button type="button" className="btn" disabled={busy} onClick={(e) => runWorkflow(e as unknown as React.FormEvent, true)}>{pageLabel("Dry run", lang)}</button>
          </div>
        </form>
        {templates.find((t) => t.id === wfForm.templateId) && (
          <div className="tiny muted mt-1">
            {templates.find((t) => t.id === wfForm.templateId)!.description} · {lang === "es" ? "límite" : "budget"}: {templates.find((t) => t.id === wfForm.templateId)!.budget.maxSteps} {pageLabel("steps,", lang)}{" "}{templates.find((t) => t.id === wfForm.templateId)!.budget.maxLlmSteps} {pageLabel("LLM steps,", lang)}{" "}{templates.find((t) => t.id === wfForm.templateId)!.budget.timeBudgetSeconds}s
          </div>
        )}
        {dryRun && (
          <div className="banner banner-info mt-2">
            <strong>{pageLabel("Dry run (task", lang)}{" "}{dryRun.taskId.slice(-6)})</strong> — {dryRun.approvalGates} {pageLabel("approval gate(s)", lang)}
            <ol className="small" style={{ margin: "6px 0 0 18px" }}>
              {dryRun.steps.map((s) => (
                <li key={s.index}>{s.title} <span className="badge">{uiLabel(s.kind, lang)}{s.requiresApproval ? ` · ${pageLabel("needs approval", lang)}` : ""}{s.checkpoint ? ` · ${pageLabel("checkpoint", lang)}` : ""}</span></li>
              ))}
            </ol>
            {dryRun.notes.map((n, i) => <div key={i} className="tiny muted">• {n}</div>)}
          </div>
        )}
        {wfRuns.length > 0 && (
          <table className="mt-2">
            <thead><tr><th>{pageLabel("Goal", lang)}</th><th>{pageLabel("Status", lang)}</th><th>{pageLabel("Progress", lang)}</th><th></th></tr></thead>
            <tbody>
              {wfRuns.slice(0, 8).map((r) => (
                <tr key={r.id}>
                  <td className="small">{r.goal.slice(0, 70)}</td>
                  <td><span className={`badge ${r.status === "completed" ? "badge-ok" : r.status === "failed" ? "badge-danger" : "badge-warn"}`}>{uiLabel(r.status, lang)}</span></td>
                  <td className="tiny muted">{r.stepsCompleted} {pageLabel("steps", lang)} · {r.llmStepsUsed} LLM</td>
                  <td>{["paused_checkpoint", "awaiting_approval", "budget_exceeded", "running"].includes(r.status) && <button className="btn btn-sm" onClick={() => resumeWorkflowRun(r.id)}>{pageLabel("Resume", lang)}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {queue.length > 0 && (
        <div className="card">
          <h3>{pageLabel("Review queue", lang)}</h3>
          <table>
            <thead><tr><th>{pageLabel("Task", lang)}</th><th>{pageLabel("Review", lang)}</th><th></th></tr></thead>
            <tbody>
              {queue.map((t) => (
                <tr key={t.id}>
                  <td className="small">{t.title}</td>
                  <td><span className="badge">{uiLabel(t.reviewStatus || "pending", lang)}</span></td>
                  <td className="right nowrap">
                    <button className="btn btn-sm btn-ok" onClick={() => reviewTask(t.id, "approved")} disabled={busy}>{pageLabel("Approve", lang)}</button>{" "}
                    <button className="btn btn-sm" onClick={() => reviewTask(t.id, "changes_requested")} disabled={busy}>{pageLabel("Request changes", lang)}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <DevWorkflowPanel />

      <div className="card">
        <h3>{pageLabel("Decision-support reports", lang)}</h3>
        <form onSubmit={buildReport}>
          <div className="field"><label htmlFor="rep-q">{pageLabel("Question", lang)}</label><input id="rep-q" value={question} onChange={(e) => setQuestion(e.target.value)} required placeholder="Should we migrate to Postgres now or after launch?" /></div>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div className="field" style={{ width: 220 }}><label htmlFor="rep-title">{pageLabel("Title", lang)}</label><input id="rep-title" value={reportForm.title} onChange={(e) => setReportForm({ ...reportForm, title: e.target.value })} /></div>
            <div className="field" style={{ width: 140 }}><label htmlFor="rep-conf">{pageLabel("Confidence", lang)}</label>
              <select id="rep-conf" value={reportForm.confidence} onChange={(e) => setReportForm({ ...reportForm, confidence: e.target.value })}>
                <option value="low">{uiLabel("low", lang)}</option><option value="medium">{uiLabel("medium", lang)}</option><option value="high">{uiLabel("high", lang)}</option>
              </select>
            </div>
          </div>
          <div className="field"><label htmlFor="rep-ass">{pageLabel("Assumptions (one per line)", lang)}</label><textarea id="rep-ass" value={reportForm.assumptions} onChange={(e) => setReportForm({ ...reportForm, assumptions: e.target.value })} /></div>
          <div className="field"><label htmlFor="rep-opt">{pageLabel("Options (blank line between options; first line = name, then “pro: …” / “con: …” lines)", lang)}</label><textarea id="rep-opt" value={reportForm.options} onChange={(e) => setReportForm({ ...reportForm, options: e.target.value })} placeholder={"Migrate now\npro: avoids rework\ncon: delays launch"} /></div>
          <div className="field"><label htmlFor="rep-ev">{pageLabel("Evidence (one source per line)", lang)}</label><textarea id="rep-ev" value={reportForm.evidence} onChange={(e) => setReportForm({ ...reportForm, evidence: e.target.value })} /></div>
          <div className="field"><label htmlFor="rep-unc">{pageLabel("Uncertainty", lang)}</label><input id="rep-unc" value={reportForm.uncertainty} onChange={(e) => setReportForm({ ...reportForm, uncertainty: e.target.value })} /></div>
          <div className="field"><label htmlFor="rep-rec">{pageLabel("Recommendation", lang)}</label><input id="rep-rec" value={reportForm.recommendation} onChange={(e) => setReportForm({ ...reportForm, recommendation: e.target.value })} /></div>
          <button className="btn btn-primary" disabled={busy}>{pageLabel("Save report", lang)}</button>
        </form>
        {reports.length > 0 && (
          <div className="mt-2">
            {reports.slice(0, 5).map((r) => (
              <details key={r.id} className="card" style={{ background: "var(--surface-2, #f8fafc)" }}>
                <summary className="small"><strong>{r.title}</strong> <span className="badge">{uiLabel(r.confidence, lang)}</span></summary>
                <pre className="tiny" style={{ whiteSpace: "pre-wrap", marginTop: 8 }}>{r.markdown}</pre>
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
