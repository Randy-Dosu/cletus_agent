import { CletusError, ErrorCodes } from "../errors";
import type { GatewayActor } from "../llm/gateway";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission } from "../types";
import { requestExternalAction, type ExecuteExternalActionOptions } from "./connector-actions";
import { connectorRequest, getConnectorAccessToken } from "./integration-service";

/**
 * Phase 8 — Gmail connector.
 * Read: message metadata + snippets (never downloads attachments). Write: draft → exact approval → send.
 */

export interface EmailSummary {
  id: string;
  threadId: string;
  from: string;
  to: string[];
  subject: string;
  snippet: string;
  date: string;
  unread: boolean;
  labels: string[];
}

function headerValue(headers: Array<{ name?: string; value?: string }>, name: string): string {
  return (headers.find((h) => (h.name || "").toLowerCase() === name.toLowerCase())?.value || "").trim();
}

export async function listGmailMessages(
  store: Store,
  actor: GatewayActor,
  input: { query?: string; maxResults?: number } = {},
  secret = "",
  opts: ExecuteExternalActionOptions & { baseUrlOverride?: string } = {},
): Promise<EmailSummary[]> {
  if (!can(actor, Permission.EMAIL_READ)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to read email", 403);
  const tokenInfo = await getConnectorAccessToken(store, actor.workspaceId, "gmail", secret, opts);
  if (!tokenInfo) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, "Gmail is not connected", 409);
  const base = opts.baseUrlOverride || "https://gmail.googleapis.com";
  const max = Math.min(Math.max(input.maxResults ?? 10, 1), 25);
  const params = new URLSearchParams({ maxResults: String(max) });
  if (input.query) params.set("q", input.query.slice(0, 200));
  const listRes = await connectorRequest("gmail", `${base}/gmail/v1/users/me/messages?${params.toString()}`, tokenInfo.token, {
    fetcher: opts.fetcher, allowedDomains: opts.allowedDomainsOverride, timeoutMs: 12_000,
  });
  if (!listRes.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `Gmail API error (${listRes.status})`, 502);
  const ids = ((listRes.json as { messages?: Array<{ id: string }> })?.messages || []).map((m) => m.id).slice(0, max);
  const out: EmailSummary[] = [];
  for (const id of ids) {
    const msgRes = await connectorRequest(
      "gmail",
      `${base}/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
      tokenInfo.token,
      { fetcher: opts.fetcher, allowedDomains: opts.allowedDomainsOverride, timeoutMs: 12_000 },
    );
    if (!msgRes.ok) continue;
    const raw = (msgRes.json || {}) as {
      id: string; threadId?: string; snippet?: string; labelIds?: string[];
      payload?: { headers?: Array<{ name?: string; value?: string }> };
    };
    const headers = raw.payload?.headers || [];
    const labels = raw.labelIds || [];
    out.push({
      id: raw.id,
      threadId: raw.threadId || "",
      from: headerValue(headers, "From"),
      to: headerValue(headers, "To").split(",").map((s) => s.trim()).filter(Boolean),
      subject: headerValue(headers, "Subject"),
      snippet: (raw.snippet || "").slice(0, 280),
      date: headerValue(headers, "Date"),
      unread: labels.includes("UNREAD"),
      labels,
    });
  }
  return out;
}

/** Draft an email send request → returns an approval bound to exact recipients, subject and body. */
export async function requestSendEmail(
  store: Store,
  actor: GatewayActor,
  secret: string,
  input: { to: string[]; cc?: string[]; subject: string; body: string },
) {
  return requestExternalAction(store, actor, secret, {
    action: { type: "gmail.send_message", connectorId: "gmail", to: input.to, cc: input.cc, subject: input.subject, body: input.body },
  });
}
