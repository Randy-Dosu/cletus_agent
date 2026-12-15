import { NextResponse } from "next/server";
import { expireStaleApprovals, listAuditEvents } from "@cletus/core";
import { getStore } from "@/lib/store";
import { withApi } from "@/lib/http";
import { requireAuth } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = withApi(async (req) => {
  const { actor } = await requireAuth();
  const store = getStore();
  await expireStaleApprovals(store, actor.workspaceId);
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const all = await store.list("approvals", { workspaceId: actor.workspaceId });
  const filtered = all
    .filter((a) => !a.deletedAt && (!status || (a as { status?: string }).status === status))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const approvals = filtered.map((a) => {
    const r = a as unknown as import("@cletus/core").Approval;
    return {
      id: r.id,
      kind: r.kind,
      status: r.status,
      purpose: r.purpose,
      provider: r.provider,
      model: r.model,
      riskLevel: r.riskLevel,
      actionHash: r.actionHash,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      requesterId: r.requesterId,
      approverId: r.approverId,
      dataSummary: r.dataSummary,
      taskId: r.taskId,
      conversationId: r.conversationId,
      decision: r.decision,
    };
  });
  return NextResponse.json({ approvals });
});
