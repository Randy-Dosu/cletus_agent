import { monitorProjects } from "@/lib/projects/monitoring";
import { appSecret } from "@/lib/env";
import { NextResponse } from "next/server";
import { deliverDueNotifications, expireStaleApprovals, processReminders, processScheduledDeletions } from "@cletus/core";
import { tickJobs } from "@/lib/jobs";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Worker tick. In production this is invoked by a scheduler (Vercel cron / external job runner)
 * protected by CRON_SECRET. In demo mode it can be called manually or from the UI.
 * Besides queued jobs it runs the periodic maintenance every time: due reminders, deferred
 * notifications, stale approvals (audited as "approval.expired") and accounts past their
 * 30-day deletion grace period. All steps are idempotent.
 */
export const POST = withApi(async (req) => {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") || "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : req.headers.get("x-cron-secret") || "";
  const demo = (process.env.CLETUS_MODE || "demo") !== "cloud";
  if (secret) {
    if (provided !== secret) return NextResponse.json({ error: { code: "forbidden", message: "Invalid cron secret" } }, { status: 403 });
  } else if (!demo) {
    return NextResponse.json({ error: { code: "forbidden", message: "CRON_SECRET is not configured" } }, { status: 403 });
  }
  const store = getStore();
  const now = new Date();
  const result = await tickJobs(20);
  const reminders = await processReminders(store, { now });
  const delivered = await deliverDueNotifications(store, { now });
  const expiredApprovals = await expireStaleApprovals(store);
  const projectMonitoring = await monitorProjects(store, appSecret(), now);
  const deletions = await processScheduledDeletions(store, { now });
  return NextResponse.json({ ok: true, ...result, reminders, notificationsDelivered: delivered.delivered, expiredApprovals, projectMonitoring, deletions });
});

export const GET = POST;
