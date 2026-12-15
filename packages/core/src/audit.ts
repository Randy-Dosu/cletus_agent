import { newId, nowIso } from "./ids";
import type { AuditEvent, AuditOutcome } from "./types";

export interface AuditInput {
  workspaceId: string | null;
  actorId: string | null;
  actorType?: "user" | "agent" | "system";
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  policyDecision?: AuditEvent["policyDecision"];
  outcome?: AuditOutcome;
  correlationId?: string | null;
  detail?: Record<string, unknown>;
}

/** Builds an audit record. Detail must never contain secrets or sensitive payloads. */
export function buildAuditEvent(input: AuditInput): AuditEvent {
  const ts = nowIso();
  return {
    id: newId("aud"),
    workspaceId: input.workspaceId,
    ownerId: input.actorId,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    actorId: input.actorId,
    actorType: input.actorType ?? "user",
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    policyDecision: input.policyDecision ?? "recorded",
    outcome: input.outcome ?? "success",
    correlationId: input.correlationId ?? null,
    detail: input.detail ?? {},
  };
}

const SENSITIVE_DETAIL_KEYS = /(password|secret|token|content|prompt|body|text|code|key)/i;

/** Strips any accidental payload fields before persisting audit details. */
export function sanitizeAuditDetail(detail: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!detail) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(detail)) {
    if (SENSITIVE_DETAIL_KEYS.test(k)) continue;
    if (typeof v === "string" && v.length > 200) out[k] = `${v.slice(0, 200)}…`;
    else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null) out[k] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === "string" || typeof x === "number")) out[k] = v.slice(0, 20);
  }
  return out;
}
