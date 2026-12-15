import { NextResponse } from "next/server";
import {
  defaultAlertPrefs,
  generateBriefing,
  getNotificationPreferences,
  listNotifications,
  markNotificationRead,
  Permission,
  updateNotificationPreferences,
} from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async (req) => {
  const { actor, user } = await requirePermission(Permission.TASKS_READ);
  const store = getStore();
  const url = new URL(req.url);
  const status = url.searchParams.get("status") || undefined;
  const notifications = await listNotifications(store, actor, { status });
  const prefs = await getNotificationPreferences(store, actor, user.timezone || "UTC");
  return NextResponse.json({ notifications, prefs: { ...prefs, alerts: prefs.alerts ?? defaultAlertPrefs() } });
});

export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.TASKS_READ);
  const body = await readJson<{
    action?: string;
    id?: string;
    emailEnabled?: boolean;
    quietHoursStart?: string | null;
    quietHoursEnd?: string | null;
    briefingEnabled?: boolean;
    alerts?: import("@cletus/core").NotificationPreferences["alerts"];
  }>(req);
  const store = getStore();
  if (body.action === "read" && body.id) {
    const n = await markNotificationRead(store, actor, body.id);
    return NextResponse.json({ ok: true, notification: n });
  }
  if (body.action === "briefing") {
    const briefing = await generateBriefing(store, actor);
    return NextResponse.json({ ok: true, briefing });
  }
  if (body.action === "update-prefs") {
    const prefs = await updateNotificationPreferences(store, actor, {
      emailEnabled: body.emailEnabled,
      quietHoursStart: body.quietHoursStart,
      quietHoursEnd: body.quietHoursEnd,
      briefingEnabled: body.briefingEnabled,
      alerts: body.alerts,
    });
    return NextResponse.json({ ok: true, prefs });
  }
  return NextResponse.json({ error: { code: "validation_error", message: "Unknown action" } }, { status: 400 });
});
