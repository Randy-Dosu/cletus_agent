import { NextResponse } from "next/server";
import { CletusError, ErrorCodes, enqueueJob, Permission, recoverInterruptedWork } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Owner view of the job queue (optionally filtered by status). */
export const GET = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.SETTINGS_MANAGE);
  const url = new URL(req.url);
  const status = url.searchParams.get("status") || undefined;
  const all = await getStore().list("jobs", { workspaceId: actor.workspaceId });
  const jobs = all
    .filter((j) => !j.deletedAt && (!status || (j as { status?: string }).status === status))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 100);
  return NextResponse.json({ jobs });
});

/** POST { action: "enqueue", type, payload? } | { action: "recover" } → manual maintenance actions. */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.SETTINGS_MANAGE);
  const body = await readJson<{ action?: string; type?: string; payload?: Record<string, unknown> }>(req);
  const store = getStore();
  if (body.action === "recover") {
    const recovered = await recoverInterruptedWork(store, actor);
    return NextResponse.json({ ok: true, ...recovered });
  }
  if (body.action === "enqueue") {
    const allowedTypes = ["reminders.tick", "briefing.generate"];
    if (!body.type || !allowedTypes.includes(body.type)) {
      throw new CletusError(ErrorCodes.VALIDATION, `type must be one of ${allowedTypes.join(", ")}`);
    }
    const job = await enqueueJob(store, { workspaceId: actor.workspaceId, ownerId: actor.id, type: body.type, payload: body.payload || {} });
    return NextResponse.json({ ok: true, job });
  }
  return NextResponse.json({ error: { code: "validation_error", message: "Unknown action" } }, { status: 400 });
});
