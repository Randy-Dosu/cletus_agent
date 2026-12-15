import { NextResponse } from "next/server";
import {
  CletusError,
  ErrorCodes,
  Permission,
  executeApprovedExternalAction,
  listCalendarEvents,
  requestCreateCalendarEvent,
} from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { appSecret } from "@/lib/env";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** List upcoming events (read-only; requires connected Google Calendar). */
export const GET = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.CALENDAR_READ);
  const url = new URL(req.url);
  try {
    const out = await listCalendarEvents(
      getStore(),
      actor,
      {
        timeMin: url.searchParams.get("timeMin") || undefined,
        timeMax: url.searchParams.get("timeMax") || undefined,
        query: url.searchParams.get("q") || undefined,
        maxResults: Number(url.searchParams.get("max") || 20),
      },
      appSecret(),
    );
    return NextResponse.json({ ok: true, ...out });
  } catch (err) {
    if (err instanceof CletusError && err.code === ErrorCodes.CONNECTOR_ERROR) {
      return NextResponse.json({ ok: false, connected: false, events: [], error: { code: err.code, message: err.message } }, { status: 409 });
    }
    throw err;
  }
});

/**
 * Create an event request. Never writes immediately: creates an approval bound to the exact
 * event details. After approval, POST /api/calendar { approvalId } executes it.
 */
export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.CALENDAR_WRITE);
  const body = await readJson<{ summary?: string; description?: string; start?: string; end?: string; timeZone?: string; attendees?: string[]; calendarId?: string }>(req);
  if (!body.summary || !body.start || !body.end) {
    return NextResponse.json({ error: { code: "validation_error", message: "summary, start and end are required" } }, { status: 400 });
  }
  const out = await requestCreateCalendarEvent(getStore(), actor, appSecret(), {
    summary: body.summary, description: body.description, start: body.start, end: body.end,
    timeZone: body.timeZone, attendees: body.attendees, calendarId: body.calendarId,
  });
  return NextResponse.json({ ok: true, requiresApproval: true, approvalId: out.approval.id, confirmation: out.confirmation, actionHash: out.approval.actionHash });
});

/** Execute an approved calendar event creation (only after the approval is in status "approved"). */
export const PUT = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.CALENDAR_WRITE);
  const body = await readJson<{ approvalId?: string }>(req);
  if (!body.approvalId) return NextResponse.json({ error: { code: "validation_error", message: "approvalId is required" } }, { status: 400 });
  const out = await executeApprovedExternalAction(getStore(), actor, body.approvalId, appSecret());
  return NextResponse.json(out);
});
