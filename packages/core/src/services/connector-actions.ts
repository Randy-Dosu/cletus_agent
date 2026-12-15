import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import type { GatewayActor } from "../llm/gateway";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission, type Approval } from "../types";
import { consumeApproval, createApproval } from "./approval-service";
import { recordAudit } from "./audit-service";
import { connectorRequest, getConnectorAccessToken, type IntegrationEnv } from "./integration-service";

/**
 * Phase 8 — External write actions. Every send/post/share/submission goes through:
 *   1) requestExternalAction() → validates, drafts an EXACT confirmation (destination, recipient,
 *      content, timing) and creates an approval bound to the action payload hash.
 *   2) Human approves in the approval inbox (two-step approve + execute).
 *   3) executeExternalAction() → re-verifies hash/actor/expiry, consumes once, performs the call.
 * Nothing is ever sent without the approval being explicitly approved for that exact payload.
 */

export type ExternalAction =
  | {
      type: "calendar.create_event";
      connectorId: "google_calendar";
      calendarId?: string;
      summary: string;
      description?: string;
      start: string; // ISO datetime
      end: string; // ISO datetime
      timeZone?: string;
      attendees?: string[];
    }
  | {
      type: "gmail.send_message";
      connectorId: "gmail";
      to: string[];
      cc?: string[];
      subject: string;
      body: string;
    }
  | {
      type: "github.create_issue";
      connectorId: "github";
      repo: string; // owner/name
      title: string;
      body?: string;
    }
  | {
      type: "github.create_comment";
      connectorId: "github";
      repo: string;
      issueNumber: number;
      body: string;
    };

const ACTION_PERMISSION: Record<ExternalAction["type"], string> = {
  "calendar.create_event": Permission.CALENDAR_WRITE,
  "gmail.send_message": Permission.EMAIL_WRITE,
  "github.create_issue": Permission.GITHUB_WRITE,
  "github.create_comment": Permission.GITHUB_WRITE,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateExternalAction(action: ExternalAction): void {
  if (!action || typeof action !== "object" || !action.type) throw new CletusError(ErrorCodes.VALIDATION, "External action is required");
  switch (action.type) {
    case "calendar.create_event": {
      if (!action.summary?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Event title is required");
      const s = new Date(action.start).getTime();
      const e = new Date(action.end).getTime();
      if (Number.isNaN(s) || Number.isNaN(e)) throw new CletusError(ErrorCodes.VALIDATION, "Event start and end must be valid datetimes");
      if (e <= s) throw new CletusError(ErrorCodes.VALIDATION, "Event end must be after start");
      for (const a of action.attendees || []) if (!EMAIL_RE.test(a)) throw new CletusError(ErrorCodes.VALIDATION, `Invalid attendee email: ${a}`);
      break;
    }
    case "gmail.send_message": {
      if (!Array.isArray(action.to) || action.to.length === 0) throw new CletusError(ErrorCodes.VALIDATION, "At least one recipient is required");
      for (const r of [...action.to, ...(action.cc || [])]) if (!EMAIL_RE.test(r)) throw new CletusError(ErrorCodes.VALIDATION, `Invalid recipient email: ${r}`);
      if (!action.subject?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Subject is required");
      if (!action.body?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Message body is required");
      break;
    }
    case "github.create_issue": {
      if (!/^[\w.-]+\/[\w.-]+$/.test(action.repo || "")) throw new CletusError(ErrorCodes.VALIDATION, "repo must be owner/name");
      if (!action.title?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Issue title is required");
      break;
    }
    case "github.create_comment": {
      if (!/^[\w.-]+\/[\w.-]+$/.test(action.repo || "")) throw new CletusError(ErrorCodes.VALIDATION, "repo must be owner/name");
      if (!Number.isInteger(action.issueNumber) || action.issueNumber <= 0) throw new CletusError(ErrorCodes.VALIDATION, "issueNumber must be a positive integer");
      if (!action.body?.trim()) throw new CletusError(ErrorCodes.VALIDATION, "Comment body is required");
      break;
    }
    default:
      throw new CletusError(ErrorCodes.VALIDATION, "Unsupported external action type");
  }
}

/** Human-readable exact confirmation (account, destination, content, timing). Shown before approval. */
export function describeExternalAction(action: ExternalAction, account?: string | null): string {
  const acct = account ? ` (as ${account})` : "";
  switch (action.type) {
    case "calendar.create_event":
      return [
        `Create calendar event${acct} in calendar: ${action.calendarId || "primary"}`,
        `Title: ${action.summary}`,
        `When: ${action.start} → ${action.end}${action.timeZone ? ` (${action.timeZone})` : ""}`,
        `Attendees: ${action.attendees?.length ? action.attendees.join(", ") : "none"}`,
        action.description ? `Description: ${action.description.slice(0, 400)}` : "",
      ].filter(Boolean).join("\n");
    case "gmail.send_message":
      return [
        `Send email${acct}`,
        `To: ${action.to.join(", ")}`,
        action.cc?.length ? `Cc: ${action.cc.join(", ")}` : "",
        `Subject: ${action.subject}`,
        `Body:\n${action.body.slice(0, 800)}`,
      ].filter(Boolean).join("\n");
    case "github.create_issue":
      return [`Create GitHub issue in ${action.repo}${acct}`, `Title: ${action.title}`, action.body ? `Body:\n${action.body.slice(0, 800)}` : ""].filter(Boolean).join("\n");
    case "github.create_comment":
      return [`Comment on GitHub ${action.repo}#${action.issueNumber}${acct}`, `Body:\n${action.body.slice(0, 800)}`].join("\n");
  }
}

export interface RequestExternalActionInput {
  action: ExternalAction;
  taskId?: string | null;
  conversationId?: string | null;
  /** Short description of what the user asked for (shown in the inbox). */
  reason?: string;
}

export async function requestExternalAction(
  store: Store,
  actor: GatewayActor,
  secret: string,
  input: RequestExternalActionInput,
): Promise<{ approval: Approval; confirmation: string; alreadyPendingApprovalId?: string }> {
  const { action } = input;
  validateExternalAction(action);
  const permission = ACTION_PERMISSION[action.type];
  if (!can(actor, permission)) throw new CletusError(ErrorCodes.FORBIDDEN, "You do not have permission for this action", 403);

  const connector = (await store.list<import("../types").Integration>("integrations", {
    workspaceId: actor.workspaceId, provider: action.connectorId,
  })).find((i) => !i.deletedAt && i.status === "connected");
  if (!connector) {
    throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `Connect ${action.connectorId} before requesting this action`, 409);
  }

  const confirmation = describeExternalAction(action, connector.accountEmail || connector.accountId || null);
  const payload = { externalAction: action, connectorId: action.connectorId, confirmation };

  // Reuse an existing pending approval for the exact same payload (avoid duplicate inbox noise).
  const pending = (await store.list<Approval>("approvals", { workspaceId: actor.workspaceId, requesterId: actor.id, status: "pending" }))
    .find((a) => !a.deletedAt && a.purpose === `external.${action.type}` && JSON.stringify(a.payload) === JSON.stringify(payload));
  if (pending) return { approval: pending, confirmation, alreadyPendingApprovalId: pending.id };

  const approval = await createApproval(store, secret, {
    workspaceId: actor.workspaceId,
    requesterId: actor.id,
    kind: "tool_call",
    purpose: `external.${action.type}`,
    provider: action.connectorId,
    model: null,
    riskLevel: "high",
    classification: "sensitive",
    categories: ["external_write", action.connectorId],
    sourceItems: [`connector:${action.connectorId}`],
    preview: confirmation,
    payload,
    taskId: input.taskId ?? null,
    conversationId: input.conversationId ?? null,
  });

  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: "external_action.requested", targetType: "approval", targetId: approval.id,
    policyDecision: "approval_required", outcome: "pending", detail: { type: action.type, connector: action.connectorId, reason: input.reason?.slice(0, 200) },
  });
  return { approval, confirmation };
}

export interface ExecuteExternalActionOptions {
  fetcher?: typeof fetch;
  env?: IntegrationEnv;
  /** Test hook: override connector API base (must still pass the domain allowlist unless domains are overridden). */
  allowedDomainsOverride?: string[];
}

function encodeRfc2822(msg: { to: string[]; cc?: string[]; subject: string; body: string }): string {
  const headers = [
    `To: ${msg.to.join(", ")}`,
    ...(msg.cc?.length ? [`Cc: ${msg.cc.join(", ")}`] : []),
    `Subject: ${msg.subject.replace(/[\r\n]/g, " ")}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "",
    msg.body,
  ];
  return Buffer.from(headers.join("\r\n"), "utf8").toString("base64url");
}

/**
 * Execute a previously approved external write. The approval must be in status "approved" and is
 * bound to the exact payload (hash), requester and expiry — consumeApproval() enforces this and
 * marks it consumed so it cannot be replayed.
 */
export async function executeExternalAction(
  store: Store,
  actor: GatewayActor,
  approvalId: string,
  secret: string,
  opts: ExecuteExternalActionOptions = {},
): Promise<{ ok: true; approvalId: string; result: unknown; type: string }> {
  const approval = await store.get<Approval>("approvals", approvalId);
  if (!approval || approval.deletedAt || approval.workspaceId !== actor.workspaceId) {
    throw new CletusError(ErrorCodes.NOT_FOUND, "Approval not found", 404);
  }
  if (approval.kind !== "tool_call" || !approval.purpose.startsWith("external.")) {
    throw new CletusError(ErrorCodes.VALIDATION, "Approval is not for an external action", 400);
  }
  const action = approval.payload.externalAction as ExternalAction | undefined;
  if (!action) throw new CletusError(ErrorCodes.VALIDATION, "Approval payload has no external action", 400);
  validateExternalAction(action);
  if (!can(actor, ACTION_PERMISSION[action.type])) throw new CletusError(ErrorCodes.FORBIDDEN, "You do not have permission for this action", 403);

  // Bind and consume (verifies action hash, actor, expiry).
  await consumeApproval(store, secret, approval.id, approval.requesterId, { payload: approval.payload });

  const tokenInfo = await getConnectorAccessToken(store, actor.workspaceId, action.connectorId, secret, { fetcher: opts.fetcher, env: opts.env });
  if (!tokenInfo) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `Connector ${action.connectorId} is not connected`, 409);
  const token = tokenInfo.token;
  const reqOpts = { fetcher: opts.fetcher, allowedDomainsOverride: opts.allowedDomainsOverride };

  let result: unknown;
  let endpoint: string;
  try {
    switch (action.type) {
      case "calendar.create_event": {
        const cal = encodeURIComponent(action.calendarId || "primary");
        endpoint = `https://www.googleapis.com/calendar/v3/calendars/${cal}/events`;
        const res = await connectorRequest(action.connectorId, endpoint, token, {
          ...reqOpts,
          method: "POST",
          body: JSON.stringify({
            summary: action.summary,
            ...(action.description ? { description: action.description } : {}),
            start: { dateTime: action.start, ...(action.timeZone ? { timeZone: action.timeZone } : {}) },
            end: { dateTime: action.end, ...(action.timeZone ? { timeZone: action.timeZone } : {}) },
            ...(action.attendees?.length ? { attendees: action.attendees.map((email) => ({ email })) } : {}),
          }),
        });
        if (!res.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `Calendar API rejected the event (${res.status})`, 502);
        result = res.json;
        break;
      }
      case "gmail.send_message": {
        endpoint = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
        const res = await connectorRequest(action.connectorId, endpoint, token, {
          ...reqOpts, method: "POST", body: JSON.stringify({ raw: encodeRfc2822(action) }),
        });
        if (!res.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `Gmail API rejected the message (${res.status})`, 502);
        result = res.json;
        break;
      }
      case "github.create_issue": {
        endpoint = `https://api.github.com/repos/${action.repo}/issues`;
        const res = await connectorRequest(action.connectorId, endpoint, token, {
          ...reqOpts, method: "POST", body: JSON.stringify({ title: action.title, ...(action.body ? { body: action.body } : {}) }),
        });
        if (!res.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `GitHub API rejected the issue (${res.status})`, 502);
        result = res.json;
        break;
      }
      case "github.create_comment": {
        endpoint = `https://api.github.com/repos/${action.repo}/issues/${action.issueNumber}/comments`;
        const res = await connectorRequest(action.connectorId, endpoint, token, {
          ...reqOpts, method: "POST", body: JSON.stringify({ body: action.body }),
        });
        if (!res.ok) throw new CletusError(ErrorCodes.CONNECTOR_ERROR, `GitHub API rejected the comment (${res.status})`, 502);
        result = res.json;
        break;
      }
    }
  } catch (err) {
    await recordAudit(store, {
      workspaceId: actor.workspaceId, actorId: actor.id, action: "external_action.failed", targetType: "approval", targetId: approval.id,
      policyDecision: "allowed", outcome: "failure", detail: { type: action.type, error: err instanceof Error ? err.message.slice(0, 200) : "unknown" },
    });
    throw err;
  }

  await recordAudit(store, {
    workspaceId: actor.workspaceId, actorId: actor.id, action: "external_action.executed", targetType: "approval", targetId: approval.id,
    policyDecision: "allowed", outcome: "success", detail: { type: action.type, connector: action.connectorId, endpoint, executedAt: nowIso() },
  });
  await store.update<import("../types").Integration>("integrations", tokenInfo.integration.id, { lastUsedAt: nowIso(), updatedAt: nowIso() });
  return { ok: true, approvalId: approval.id, result, type: action.type };
}

/** Build a pending notification for the owner when an external action awaits approval (optional convenience). */
export function externalActionSummary(action: ExternalAction): string {
  switch (action.type) {
    case "calendar.create_event": return `Calendar event: ${action.summary}`;
    case "gmail.send_message": return `Email to ${action.to.join(", ")}: ${action.subject}`;
    case "github.create_issue": return `GitHub issue in ${action.repo}: ${action.title}`;
    case "github.create_comment": return `GitHub comment on ${action.repo}#${action.issueNumber}`;
  }
}
