import { NextResponse } from "next/server";
import {
  recordAudit,
  can,
  consumeApproval,
  type UserProfile,
  listMessages,
  Permission,
  resumeAfterApproval,
  runTask,
  runGateway,
  type LlmMessage,
  getActorForUser,
  type Approval,
  type Task,
  type Approval as ApprovalType,
} from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { appSecret } from "@/lib/env";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Execute an approved request (approval must already be in status "approved").
 * - llm_call with conversationId → resumes the chat message through the gateway
 * - llm_call or tool_call with taskId → resumes the task run
 * The gateway/task runner re-verifies the action hash, actor and expiry and consumes the approval.
 */
export const POST = withApi(async (_req, _ctx, params) => {
  const { actor, user } = await requirePermission(Permission.LLM_APPROVE);
  const store = getStore();
  const approval = await store.get<Approval>("approvals", params.id);
  if (!approval || approval.deletedAt || approval.workspaceId !== actor.workspaceId) {
    return NextResponse.json({ error: { code: "not_found", message: "Approval not found" } }, { status: 404 });
  }
  if (approval.status !== "approved") {
    return NextResponse.json(
      { error: { code: "approval_required", message: `Approval must be approved first (currently ${approval.status})` } },
      { status: 409 },
    );
  }

  if (approval.kind === "llm_call" && approval.conversationId) {
    const out = await resumeAfterApproval(store, actor, approval.id);
    return NextResponse.json({
      ok: true,
      kind: "chat",
      conversationId: approval.conversationId,
      assistantMessage: out.assistantMessage,
      messages: await listMessages(store, approval.conversationId),
      provider: out.provider,
      model: out.model,
    });
  }

  if (approval.kind === "llm_call" && approval.purpose === "research.summarize") {
    if (approval.requesterId !== actor.id || !can(actor, Permission.RESEARCH)) {
      return NextResponse.json({ error: { code: "forbidden", message: "Only the research requester can execute this approved summary" } }, { status: 403 });
    }
    const messages = approval.payload.messages;
    if (!Array.isArray(messages) || !messages.every((m) => m && typeof m === "object" && ["system", "user", "assistant"].includes(m.role) && typeof m.content === "string")) {
      return NextResponse.json({ error: { code: "validation_error", message: "Invalid research approval payload" } }, { status: 400 });
    }
    const result = await runGateway(store, { actor, purpose: "research.summarize", provider: approval.provider, model: approval.model, messages: messages as LlmMessage[], sourceClassification: "sensitive", approvalId: approval.id });
    if (!result.ok) return NextResponse.json({ error: { code: "approval_required", message: "Approval is no longer valid; run the research again." } }, { status: 409 });
    return NextResponse.json({ ok: true, kind: "research", answer: result.response.content });
  }

  if (approval.taskId) {
    const task = await store.get<Task>("tasks", approval.taskId);
    if (!task || task.deletedAt) {
      return NextResponse.json({ error: { code: "not_found", message: "Task not found" } }, { status: 404 });
    }
    // Ensure the task's approval link is ready, then run.
    const taskOwnerId = task.ownerId || actor.id;
    const taskOwner = await store.get<UserProfile>("users", taskOwnerId);
    const runActor = taskOwner ? await getActorForUser(store, taskOwner) : actor;
    const result = await runTask(store, runActor, task.id);
    return NextResponse.json({
      ok: true,
      kind: "task",
      task: result.task,
      steps: result.steps,
      status: result.status,
      needsApproval: result.needsApproval ?? null,
    });
  }

  // External write action (calendar event, email send, GitHub issue/comment): execute exactly what was approved.
  if (approval.kind === "tool_call" && approval.purpose.startsWith("external.")) {
    const { executeExternalAction } = await import("@cletus/core");
    const out = await executeExternalAction(store, actor, approval.id, appSecret());
    await recordAudit(store, {
      workspaceId: actor.workspaceId, actorId: actor.id, action: "approval.executed", targetType: "approval", targetId: approval.id,
      policyDecision: "allowed", outcome: "success", detail: { kind: "external", purpose: approval.purpose },
    });
    return NextResponse.json({ ok: true, kind: "external", approvalId: approval.id, type: out.type, result: out.result });
  }

  // Tool call without task: consume approval to bind and record, then return acknowledgement.
  await consumeApproval(store, appSecret(), approval.id, approval.requesterId, { payload: approval.payload });
  return NextResponse.json({ ok: true, kind: "tool", consumed: true });
});
