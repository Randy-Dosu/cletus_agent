import { CletusError, ErrorCodes } from "../errors";
import type { GatewayActor } from "../llm/gateway";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission } from "../types";
import { executeExternalAction, type ExecuteExternalActionOptions } from "./connector-actions";
import { connectorRequest, getConnectorAccessToken, type IntegrationEnv } from "./integration-service";

/**
 * Phase 8 — Google Calendar (read free/busy + events; writes only through the approved external action flow).
 */

export interface CalendarEvent {
  id: string;
  summary: string;
  description?: string | null;
  start: string;
  end: string;
  allDay: boolean;
  location?: string | null;
  attendees: string[];
  htmlLink?: string | null;
  status?: string | null;
}

function normalizeGoogleEvent(raw: Record<string, unknown>): CalendarEvent {
  const start = (raw.start || {}) as { dateTime?: string; date?: string };
  const end = (raw.end || {}) as { dateTime?: string; date?: string };
  const attendees = Array.isArray(raw.attendees)
    ? (raw.attendees as Array<{ email?: string }>).map((a) => a.email || "").filter(Boolean)
    : [];
  const allDay = Boolean(start.date && !start.dateTime);
  return {
    id: String(raw.id || ""),
    summary: String(raw.summary || "(no title)"),
    description: raw.description ? String(raw.description) : null,
    start: start.dateTime || (start.date ? `${start.date}T00:00:00Z` : ""),
    end: end.dateTime || (end.date ? `${end.date}T00:00:00Z` : ""),
    allDay,
    location: raw.location ? String(raw.location) : null,
    attendees,
    htmlLink: raw.htmlLink ? String(raw.htmlLink) : null,
    status: raw.status ? String(raw.status) : null,
  };
}

export interface ListEventsInput {
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
  calendarId?: string;
  /** Optional keyword filter applied to title/description after retrieval. */
  query?: string;
}

export interface CalendarGatewayOptions extends ExecuteExternalActionOptions {
  /** In demo/test, replace the Google base URL (domain allowlist still applies to the replacement). */
  baseUrlOverride?: string;
}

export async function listCalendarEvents(
  store: Store,
  actor: GatewayActor,
  input: ListEventsInput = {},
  secret = "",
  opts: CalendarGatewayOptions = {},
): Promise<{ events: CalendarEvent[]; timeMin: string; timeMax: string; calendar: string }> {
  if (!can(actor, Permission.CALENDAR_READ)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to read calendar", 403);
  const now = new Date();
  const timeMin = input.timeMin && !Number.isNaN(Date.parse(input.timeMin)) ? new Date(input.timeMin).toISOString() : now.toISOString();
  const timeMax = input.timeMax && !Number.isNaN(Date.parse(input.timeMax))
    ? new Date(input.timeMax).toISOString()
    : new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
  if (Date.parse(timeMax) <= Date.parse(timeMin)) throw new CletusError(ErrorCodes.VALIDATION, "timeMax must be after timeMin");

  const tokenInfo = await getConnectorAccessToken(store, actor.workspaceId, "google_calendar", secret, opts);
  if (!tokenInfo) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Google Calendar is not connected", 409);

  const calendarId = input.calendarId || "primary";
  const base = opts.baseUrlOverride || "https://www.googleapis.com";
  const params = new URLSearchParams({
    timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: String(Math.min(Math.max(input.maxResults ?? 20, 1), 50)),
  });
  const url = `${base}/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`;
  const res = await connectorRequest("google_calendar", url, tokenInfo.token, {
    fetcher: opts.fetcher, allowedDomains: opts.allowedDomainsOverride, timeoutMs: 12_000,
  });
  if (!res.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `Calendar API error (${res.status})`, 502);
  const json = (res.json || {}) as { items?: Array<Record<string, unknown>> };
  let events = (json.items || []).map(normalizeGoogleEvent).filter((e) => e.id);
  if (input.query) {
    const q = input.query.toLowerCase();
    events = events.filter((e) => `${e.summary} ${e.description || ""}`.toLowerCase().includes(q));
  }
  return { events, timeMin, timeMax, calendar: calendarId };
}

/** Request creating an event — returns an approval; nothing is written until it is approved + executed. */
export async function requestCreateCalendarEvent(
  store: Store,
  actor: GatewayActor,
  secret: string,
  input: { summary: string; description?: string; start: string; end: string; timeZone?: string; attendees?: string[]; calendarId?: string },
) {
  const { requestExternalAction } = await import("./connector-actions");
  return requestExternalAction(store, actor, secret, {
    action: {
      type: "calendar.create_event",
      connectorId: "google_calendar",
      calendarId: input.calendarId,
      summary: input.summary,
      description: input.description,
      start: input.start,
      end: input.end,
      timeZone: input.timeZone,
      attendees: input.attendees,
    },
  });
}

export async function executeApprovedExternalAction(
  store: Store,
  actor: GatewayActor,
  approvalId: string,
  secret: string,
  opts: ExecuteExternalActionOptions = {},
) {
  return executeExternalAction(store, actor, approvalId, secret, opts);
}

export type { IntegrationEnv };
