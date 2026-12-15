import { NextResponse } from "next/server";
import { askAboutFiles, Permission, summarizeFile } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.FILES_READ);
  const store = getStore();
  const body = await readJson<{
    mode?: "ask" | "summarize";
    question?: string;
    fileIds?: string[];
    fileId?: string;
    conversationId?: string | null;
    approvalId?: string;
  }>(req);

  if (body.mode === "summarize" && body.fileId) {
    const out = await summarizeFile(store, actor, body.fileId, { approvalId: body.approvalId });
    if ("approvalRequired" in out) {
      const approval = await store.get("approvals", out.approvalId);
      return NextResponse.json({ ok: true, status: "approval_required", approvalId: out.approvalId, approval });
    }
    return NextResponse.json({ ok: true, status: "answered", summary: out.summary, citations: out.citations });
  }

  if (!body.question) {
    return NextResponse.json({ error: { code: "validation_error", message: "question is required" } }, { status: 400 });
  }
  const out = await askAboutFiles(store, actor, {
    question: body.question,
    fileIds: body.fileIds?.length ? body.fileIds : body.fileId ? [body.fileId] : undefined,
    conversationId: body.conversationId ?? null,
    approvalId: body.approvalId,
  });
  if ("approvalRequired" in out) {
    const approval = await store.get("approvals", out.approvalId);
    return NextResponse.json({ ok: true, status: "approval_required", approvalId: out.approvalId, approval });
  }
  return NextResponse.json({ ok: true, status: "answered", answer: out.answer, citations: out.citations, provider: out.provider, model: out.model });
});
