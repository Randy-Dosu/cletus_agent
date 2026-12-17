import { NextResponse } from "next/server";
import { CletusError, ErrorCodes, listFilesForActor, Permission } from "@cletus/core";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { generatePrep, quizView, streak, submitQuiz, visibleQuiz, type PrepActivity, type PrepAttempt, type PrepMode, type PrepQuiz } from "@/lib/prep/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export const GET = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.FILES_READ);
  const store = getStore(); const url = new URL(req.url); const id = url.searchParams.get("quiz");
  if (id) {
    const quiz = await visibleQuiz(store, actor, id);
    const attempts = quiz.shared ? (await store.list<PrepAttempt>("prep_attempts", { quizId: id })).filter((a) => !a.deletedAt) : [];
    const best = new Map<string, PrepAttempt>();
    for (const a of attempts) { const previous = best.get(a.ownerId || ""); if (!previous || a.correct / a.total > previous.correct / previous.total) best.set(a.ownerId || "", a); }
    const leaderboard = Array.from(best.values()).sort((a, b) => b.correct / b.total - a.correct / a.total).slice(0, 20).map((a) => ({ label: a.ownerId === actor.id ? "You" : "Learner", correct: a.correct, total: a.total }));
    return NextResponse.json({ quiz: quizView(quiz), leaderboard });
  }
  const files = (await listFilesForActor(store, actor)).filter((f) => f.workspaceId === actor.workspaceId && f.status === "parsed").map((f) => ({ id: f.id, filename: f.filename }));
  const own = (await store.list<PrepQuiz>("prep_quizzes", { ownerId: actor.id, workspaceId: actor.workspaceId })).filter((q) => !q.deletedAt);
  const shared = (await store.list<PrepQuiz>("prep_quizzes", { shared: true })).filter((q) => !q.deletedAt);
  const activity = (await store.list<PrepActivity>("prep_activity", { ownerId: actor.id, workspaceId: actor.workspaceId })).filter((a) => !a.deletedAt);
  const attempts = (await store.list<PrepAttempt>("prep_attempts", { ownerId: actor.id, workspaceId: actor.workspaceId })).filter((a) => !a.deletedAt);
  return NextResponse.json({ files, own: own.map((q) => ({ id: q.id, title: q.title, shared: q.shared })), shared: shared.map((q) => ({ id: q.id, title: q.title })), streak: streak(activity.map((a) => a.createdAt)), completed: attempts.length, average: attempts.length ? Math.round(100 * attempts.reduce((n, a) => n + a.correct / a.total, 0) / attempts.length) : null });
});

export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.FILES_READ);
  const store = getStore();
  const body = await readJson<{ action?: string; fileId?: string; mode?: PrepMode; text?: string; approvalId?: string; quizId?: string; answers?: unknown; shared?: boolean }>(req);
  if (body.action === "generate") {
    if (!body.fileId || !body.mode) throw new CletusError(ErrorCodes.VALIDATION, "Select a file and activity", 400);
    return NextResponse.json(await generatePrep(store, actor, { fileId: body.fileId, mode: body.mode, text: body.text, approvalId: body.approvalId }));
  }
  if (body.action === "submit" && body.quizId) return NextResponse.json(await submitQuiz(store, actor, body.quizId, body.answers));
  if (body.action === "share" && body.quizId && typeof body.shared === "boolean") {
    const q = await visibleQuiz(store, actor, body.quizId);
    if (q.ownerId !== actor.id || q.workspaceId !== actor.workspaceId) throw new CletusError(ErrorCodes.FORBIDDEN, "Only the quiz owner can change sharing", 403);
    await store.update<PrepQuiz>("prep_quizzes", q.id, { shared: body.shared });
    return NextResponse.json({ ok: true });
  }
  throw new CletusError(ErrorCodes.VALIDATION, "Unknown action", 400);
});
