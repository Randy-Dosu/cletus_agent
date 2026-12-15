import { NextResponse } from "next/server";
import { Permission, SUCCESS_METRICS, buildOperationsSnapshot, listAnomalousActions, listChangeRecords, recordChange } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Operations snapshot (queue, providers, spend, tasks, approvals, agents), anomalies, change records, metric definitions. */
export const GET = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.SETTINGS_MANAGE);
  const url = new URL(req.url);
  const store = getStore();
  const [snapshot, anomalies, changes] = await Promise.all([
    buildOperationsSnapshot(store, actor),
    listAnomalousActions(store, actor, { sinceDays: Number(url.searchParams.get("days") || 7) }),
    listChangeRecords(store, actor),
  ]);
  return NextResponse.json({ ok: true, snapshot, anomalies, changes, metrics: SUCCESS_METRICS });
});

/** POST { changeType, summary, adrReference?, effectiveAt? } → change-control record (ADR required for policy changes). */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.SETTINGS_MANAGE);
  const body = await readJson<{ changeType?: "classification" | "llm_policy" | "retention" | "provider_allowlist" | "approval_matrix" | "agent_privileges" | "tenant_boundary" | "other"; summary?: string; adrReference?: string; effectiveAt?: string }>(req);
  if (!body.changeType || !body.summary) return NextResponse.json({ error: { code: "validation_error", message: "changeType and summary are required" } }, { status: 400 });
  const record = await recordChange(getStore(), actor, { changeType: body.changeType, summary: body.summary, adrReference: body.adrReference, effectiveAt: body.effectiveAt });
  return NextResponse.json({ ok: true, record });
});
