import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import type { Store } from "../store";
import type { BaseRecord } from "../types";

/**
 * Phase 9 — Decision-support report builder.
 * A structured report template with explicit sections: assumptions, options, evidence, uncertainty,
 * recommendation. The report is assembled from caller-provided content (which may come from the LLM
 * through the privacy gateway); this service validates and stores it — it never calls a model itself.
 */

export interface DecisionOption {
  name: string;
  pros: string[];
  cons: string[];
  cost?: string;
  risk?: string;
  evidence?: string[];
}

export interface DecisionReport extends BaseRecord {
  title: string;
  question: string;
  assumptions: string[];
  options: DecisionOption[];
  evidence: Array<{ source: string; retrievedAt?: string; note?: string }>;
  uncertainty: string;
  recommendation: string;
  confidence: "low" | "medium" | "high";
  status: "draft" | "final";
}

export interface CreateDecisionReportInput {
  title: string;
  question: string;
  assumptions?: string[];
  options?: DecisionOption[];
  evidence?: Array<{ source: string; retrievedAt?: string; note?: string }>;
  uncertainty?: string;
  recommendation?: string;
  confidence?: "low" | "medium" | "high";
}

export async function createDecisionReport(
  store: Store,
  actor: { id: string; workspaceId: string },
  input: CreateDecisionReportInput,
): Promise<DecisionReport> {
  if (!input.title?.trim() || !input.question?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "title and question are required");
  const ts = nowIso();
  const report: DecisionReport = {
    id: newId("dcr"), workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: ts, updatedAt: ts, deletedAt: null,
    title: input.title.trim().slice(0, 200), question: input.question.trim().slice(0, 2000),
    assumptions: (input.assumptions || []).slice(0, 20).map((a) => String(a).slice(0, 500)),
    options: (input.options || []).slice(0, 10).map((o) => ({
      name: String(o.name || "Option").slice(0, 120),
      pros: (o.pros || []).slice(0, 10).map((x) => String(x).slice(0, 300)),
      cons: (o.cons || []).slice(0, 10).map((x) => String(x).slice(0, 300)),
      cost: o.cost ? String(o.cost).slice(0, 200) : undefined,
      risk: o.risk ? String(o.risk).slice(0, 200) : undefined,
      evidence: (o.evidence || []).slice(0, 10).map((x) => String(x).slice(0, 300)),
    })),
    evidence: (input.evidence || []).slice(0, 30).map((e) => ({ source: String(e.source).slice(0, 400), retrievedAt: e.retrievedAt, note: e.note ? String(e.note).slice(0, 400) : undefined })),
    uncertainty: (input.uncertainty || "Not stated — treat conclusions as provisional.").slice(0, 2000),
    recommendation: (input.recommendation || "No recommendation yet.").slice(0, 2000),
    confidence: input.confidence || "low",
    status: "draft",
  };
  await store.insert("decision_reports", report);
  return report;
}

/** Deterministic fallback report scaffold when only a question is available (no model call). */
export function scaffoldDecisionReport(question: string): CreateDecisionReportInput {
  return {
    title: question.length > 80 ? `${question.slice(0, 77)}…` : question,
    question,
    assumptions: ["Assumptions have not been verified yet.", "Constraints and success criteria need owner confirmation."],
    options: [],
    evidence: [],
    uncertainty: "High — no evidence has been gathered yet.",
    recommendation: "Gather evidence and compare at least two options before deciding.",
    confidence: "low",
  };
}

export function renderDecisionReportMarkdown(r: DecisionReport): string {
  const lines: string[] = [
    `# ${r.title}`,
    "",
    `**Question:** ${r.question}`,
    "",
    "## Assumptions",
    ...(r.assumptions.length ? r.assumptions.map((a) => `- ${a}`) : ["- None stated"]),
    "",
    "## Options",
  ];
  if (r.options.length === 0) lines.push("- No options compared yet.");
  for (const o of r.options) {
    lines.push(`### ${o.name}`);
    lines.push(`- Pros: ${o.pros.length ? o.pros.join("; ") : "—"}`);
    lines.push(`- Cons: ${o.cons.length ? o.cons.join("; ") : "—"}`);
    if (o.cost) lines.push(`- Cost: ${o.cost}`);
    if (o.risk) lines.push(`- Risk: ${o.risk}`);
    if (o.evidence?.length) lines.push(`- Evidence: ${o.evidence.join("; ")}`);
  }
  lines.push("", "## Evidence");
  lines.push(...(r.evidence.length ? r.evidence.map((e) => `- ${e.source}${e.retrievedAt ? ` (retrieved ${e.retrievedAt.slice(0, 10)})` : ""}${e.note ? ` — ${e.note}` : ""}`) : ["- No evidence recorded"]));
  lines.push("", "## Uncertainty", r.uncertainty, "", "## Recommendation", `**${r.recommendation}** (confidence: ${r.confidence})`);
  return lines.join("\n");
}

export async function listDecisionReports(store: Store, actor: { workspaceId: string }): Promise<DecisionReport[]> {
  const all = await store.list<DecisionReport>("decision_reports", { workspaceId: actor.workspaceId });
  return all.filter((r) => !r.deletedAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
