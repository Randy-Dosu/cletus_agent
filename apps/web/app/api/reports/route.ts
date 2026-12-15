import { NextResponse } from "next/server";
import { Permission, createDecisionReport, listDecisionReports, renderDecisionReportMarkdown, scaffoldDecisionReport } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  const { actor } = await requirePermission(Permission.TASKS_READ);
  const reports = await listDecisionReports(getStore(), actor);
  return NextResponse.json({ reports: reports.map((r) => ({ ...r, markdown: renderDecisionReportMarkdown(r) })) });
});

/** POST { question } scaffolds a report; POST { title, question, assumptions?, options?, evidence?, uncertainty?, recommendation?, confidence? } saves one. */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.TASKS_WRITE);
  const body = await readJson<{
    title?: string; question?: string; assumptions?: string[];
    options?: Array<{ name: string; pros: string[]; cons: string[]; cost?: string; risk?: string; evidence?: string[] }>;
    evidence?: Array<{ source: string; retrievedAt?: string; note?: string }>;
    uncertainty?: string; recommendation?: string; confidence?: "low" | "medium" | "high";
    scaffoldOnly?: boolean;
  }>(req);
  if (!body.question?.trim()) return NextResponse.json({ error: { code: "validation_error", message: "question is required" } }, { status: 400 });
  if (body.scaffoldOnly) {
    return NextResponse.json({ ok: true, scaffold: scaffoldDecisionReport(body.question) });
  }
  const report = await createDecisionReport(getStore(), actor, {
    title: body.title || body.question.slice(0, 80), question: body.question,
    assumptions: body.assumptions, options: body.options, evidence: body.evidence,
    uncertainty: body.uncertainty, recommendation: body.recommendation, confidence: body.confidence,
  });
  return NextResponse.json({ ok: true, report, markdown: renderDecisionReportMarkdown(report) });
});
