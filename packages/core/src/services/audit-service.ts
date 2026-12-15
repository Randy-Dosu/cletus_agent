import { buildAuditEvent, sanitizeAuditDetail, type AuditInput } from "../audit";
import { log } from "../logging";
import type { Collection, Store } from "../store";
import type { AuditEvent } from "../types";

export async function recordAudit(store: Store, input: AuditInput): Promise<AuditEvent> {
  const event = buildAuditEvent({ ...input, detail: sanitizeAuditDetail(input.detail) });
  await store.insert("audit_events" as Collection, event);
  log("info", "audit.recorded", {
    action: event.action,
    actorId: event.actorId,
    workspaceId: event.workspaceId,
    outcome: event.outcome,
    policyDecision: event.policyDecision,
    correlationId: event.correlationId,
  });
  return event;
}

export async function listAuditEvents(
  store: Store,
  workspaceId: string,
  opts: { limit?: number; action?: string } = {},
): Promise<AuditEvent[]> {
  const events = await store.list<AuditEvent>("audit_events", { workspaceId, ...(opts.action ? { action: opts.action } : {}) });
  return events.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, opts.limit ?? 200);
}
