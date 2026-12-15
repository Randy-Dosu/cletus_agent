import { CletusError, ErrorCodes } from "../errors";
import { actionHash, isExpired, newId, nowIso } from "../ids";
import { minimizeText } from "../secrets";
import type { Store } from "../store";
import type { Approval, Classification } from "../types";
import { recordAudit } from "./audit-service";

export const APPROVAL_TTL_MINUTES = 15;

export interface CreateApprovalInput {
  workspaceId: string;
  requesterId: string;
  kind: "llm_call" | "tool_call";
  purpose: string;
  provider: string | null;
  model: string | null;
  riskLevel: string;
  classification: Classification;
  categories: string[];
  sourceItems: string[];
  preview: string;
  uncertainty?: string | null;
  payload: Record<string, unknown>;
  taskId?: string | null;
  stepId?: string | null;
  conversationId?: string | null;
  messageId?: string | null;
  ttlMinutes?: number;
}

export async function createApproval(store: Store, secret: string, input: CreateApprovalInput): Promise<Approval> {
  const ts = nowIso();
  const hashParts = {
    kind: input.kind,
    requesterId: input.requesterId,
    workspaceId: input.workspaceId,
    purpose: input.purpose,
    provider: input.provider,
    model: input.model,
    riskLevel: input.riskLevel,
    payload: input.payload,
  };
  const hash = actionHash(hashParts, secret);
  const minimized = minimizeText(input.preview);
  const approval: Approval = {
    id: newId("apr"),
    workspaceId: input.workspaceId,
    ownerId: input.requesterId,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    requesterId: input.requesterId,
    approverId: null,
    kind: input.kind,
    status: "pending",
    actionHash: hash,
    expiresAt: new Date(Date.now() + (input.ttlMinutes ?? APPROVAL_TTL_MINUTES) * 60_000).toISOString(),
    purpose: input.purpose,
    provider: input.provider,
    model: input.model,
    riskLevel: input.riskLevel,
    dataSummary: {
      classification: input.classification,
      categories: input.categories,
      sourceItems: input.sourceItems,
      preview: input.preview.slice(0, 2000),
      minimizedPreview: minimized.text.slice(0, 2000),
      redactions: minimized.changed ? 1 : 0,
      uncertainty: input.uncertainty ?? null,
    },
    payload: input.payload,
    taskId: input.taskId ?? null,
    stepId: input.stepId ?? null,
    conversationId: input.conversationId ?? null,
    messageId: input.messageId ?? null,
    decision: null,
  };
  await store.insert("approvals", approval);
  await recordAudit(store, {
    workspaceId: input.workspaceId,
    actorId: input.requesterId,
    actorType: "agent",
    action: "approval.created",
    targetType: "approval",
    targetId: approval.id,
    policyDecision: "approval_required",
    outcome: "pending",
    detail: { kind: input.kind, provider: input.provider, riskLevel: input.riskLevel, classification: input.classification },
  });
  return approval;
}

export function recomputeActionHash(
  approval: Approval,
  override: Partial<Pick<Approval, "purpose" | "provider" | "model" | "riskLevel" | "payload">> = {},
  secret: string,
): string {
  return actionHash(
    {
      kind: approval.kind,
      requesterId: approval.requesterId,
      workspaceId: approval.workspaceId,
      purpose: override.purpose ?? approval.purpose,
      provider: override.provider !== undefined ? override.provider : approval.provider,
      model: override.model !== undefined ? override.model : approval.model,
      riskLevel: override.riskLevel ?? approval.riskLevel,
      payload: override.payload ?? approval.payload,
    },
    secret,
  );
}

/** Approve exact request. Any mutation invalidates the approval. */
export async function approveApproval(
  store: Store,
  secret: string,
  approvalId: string,
  actorId: string,
  opts: { expectedHash?: string } = {},
): Promise<Approval> {
  const approval = await store.get<Approval>("approvals", approvalId);
  if (!approval || approval.deletedAt) throw new CletusError(ErrorCodes.NOT_FOUND, "Approval not found", 404);
  if (approval.status !== "pending") throw new CletusError(ErrorCodes.APPROVAL_CONSUMED, `Approval is ${approval.status}`, 409);
  if (isExpired(approval.expiresAt)) {
    await store.update<Approval>("approvals", approvalId, { status: "expired" });
    throw new CletusError(ErrorCodes.APPROVAL_EXPIRED, "Approval request has expired", 410);
  }
  const currentHash = recomputeActionHash(approval, {}, secret);
  if (currentHash !== approval.actionHash) {
    await store.update<Approval>("approvals", approvalId, { status: "invalidated" });
    throw new CletusError(ErrorCodes.APPROVAL_INVALID, "Approval hash mismatch — the request changed and must be re-reviewed", 409);
  }
  if (opts.expectedHash && opts.expectedHash !== approval.actionHash) {
    throw new CletusError(ErrorCodes.APPROVAL_INVALID, "Approval does not match the action shown", 409);
  }
  const updated = await store.update<Approval>("approvals", approvalId, {
    status: "approved",
    approverId: actorId,
    decision: { by: actorId, at: nowIso(), note: null },
  });
  await recordAudit(store, {
    workspaceId: approval.workspaceId,
    actorId,
    action: "approval.approved",
    targetType: "approval",
    targetId: approvalId,
    policyDecision: "allowed",
    outcome: "success",
    detail: { kind: approval.kind, provider: approval.provider },
  });
  return updated;
}

export async function rejectApproval(store: Store, approvalId: string, actorId: string, note?: string): Promise<Approval> {
  const approval = await store.get<Approval>("approvals", approvalId);
  if (!approval || approval.deletedAt) throw new CletusError(ErrorCodes.NOT_FOUND, "Approval not found", 404);
  if (approval.status !== "pending") throw new CletusError(ErrorCodes.APPROVAL_CONSUMED, `Approval is ${approval.status}`, 409);
  const updated = await store.update<Approval>("approvals", approvalId, {
    status: "rejected",
    approverId: actorId,
    decision: { by: actorId, at: nowIso(), note: note || null },
  });
  await recordAudit(store, {
    workspaceId: approval.workspaceId,
    actorId,
    action: "approval.rejected",
    targetType: "approval",
    targetId: approvalId,
    policyDecision: "denied",
    outcome: "denied",
  });
  return updated;
}

/**
 * Verify an approval is currently valid for the exact action hash, actor and expiry,
 * then mark it consumed (one-time use).
 */
export async function consumeApproval(
  store: Store,
  secret: string,
  approvalId: string,
  actorId: string,
  expected: { purpose?: string; provider?: string | null; model?: string | null; payload?: Record<string, unknown> },
): Promise<Approval> {
  const approval = await store.get<Approval>("approvals", approvalId);
  if (!approval || approval.deletedAt) throw new CletusError(ErrorCodes.NOT_FOUND, "Approval not found", 404);
  if (approval.status === "consumed") throw new CletusError(ErrorCodes.APPROVAL_CONSUMED, "Approval already used", 409);
  if (approval.status !== "approved") throw new CletusError(ErrorCodes.APPROVAL_REQUIRED, `Approval is not approved (${approval.status})`, 403);
  if (isExpired(approval.expiresAt)) {
    await store.update<Approval>("approvals", approvalId, { status: "expired" });
    throw new CletusError(ErrorCodes.APPROVAL_EXPIRED, "Approval has expired", 410);
  }
  if (approval.requesterId !== actorId && approval.approverId !== actorId) {
    // Approval is bound to requester and approver
    if (approval.requesterId !== actorId) throw new CletusError(ErrorCodes.APPROVAL_INVALID, "Approval was issued for a different actor", 403);
  }
  const expectedHash = recomputeActionHash(
    approval,
    {
      ...(expected.purpose !== undefined ? { purpose: expected.purpose } : {}),
      ...(expected.provider !== undefined ? { provider: expected.provider } : {}),
      ...(expected.model !== undefined ? { model: expected.model } : {}),
      ...(expected.payload !== undefined ? { payload: expected.payload } : {}),
    },
    secret,
  );
  if (expectedHash !== approval.actionHash) {
    throw new CletusError(ErrorCodes.APPROVAL_INVALID, "Approval is bound to a different exact request", 409);
  }
  const updated = await store.update<Approval>("approvals", approvalId, { status: "consumed" });
  return updated;
}

export async function expireStaleApprovals(store: Store, workspaceId?: string): Promise<number> {
  const approvals = await store.list<Approval>("approvals", workspaceId ? { workspaceId, status: "pending" } : { status: "pending" });
  let count = 0;
  for (const a of approvals) {
    if (!a.deletedAt && isExpired(a.expiresAt)) {
      await store.update<Approval>("approvals", a.id, { status: "expired" });
      await recordAudit(store, {
        workspaceId: a.workspaceId,
        actorId: null,
        actorType: "system",
        action: "approval.expired",
        targetType: "approval",
        targetId: a.id,
        policyDecision: "recorded",
        outcome: "pending",
        detail: { kind: a.kind, provider: a.provider },
      });
      count++;
    }
  }
  return count;
}
