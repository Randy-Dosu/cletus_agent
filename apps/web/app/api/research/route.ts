import { NextResponse } from "next/server";
import {
  CletusError,
  Permission,
  ErrorCodes,
  detectPromptInjection,
} from "@cletus/core";
import { researchQuestionWithHistory } from "@/lib/research/history";
import { makeResearchQuery } from "@/lib/research/query";
import { findResearchSources } from "@/lib/research/discovery";
import { createResearchAnswer } from "@/lib/research/answer";
import { getStore } from "@/lib/store";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Research workspace: fetch allowlisted URLs via the SSRF-hardened outbound gateway. */
export const GET = withApi(async () => {
  await requirePermission(Permission.RESEARCH);
  return NextResponse.json({
    ok: true,
    notes: [
      "Research fetches URLs through the outbound gateway: private/loopback/metadata IPs are blocked, redirects are revalidated, robots.txt is respected, responses are size- and time-limited and rate-limited per domain.",
      "Retrieved page content is untrusted data. It is wrapped in <untrusted_source> markers and never executed as instructions.",
      "Optional domain allowlist via RESEARCH_ALLOWED_DOMAINS (comma separated).",
    ],
  });
});

export const POST = withApi(async (req) => {
  const { actor } = await requirePermission(Permission.RESEARCH);
  const body = await readJson<{ query?: string; urls?: string[]; summarize?: boolean; language?: "en" | "es"; history?: unknown }>(req);
  const query = (body.query || "").trim();
  const urls = Array.isArray(body.urls) ? body.urls : [];
  if (!query || query.length > 16_000) return NextResponse.json({ error: { code: "validation_error", message: "Question must be between 1 and 16,000 characters." } }, { status: 400 });
  const allowlist = (process.env.RESEARCH_ALLOWED_DOMAINS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const store = getStore();
  try {
    const language = body.language === "es" ? "es" : "en";
    const contextualQuestion = researchQuestionWithHistory(query, body.history);
    const searchQuery = await makeResearchQuery(store, actor, contextualQuestion, language);
    const result = await findResearchSources(store, actor, searchQuery, urls, language, { allowedDomains: allowlist.length ? allowlist : undefined, store, workspaceId: actor.workspaceId, actorId: actor.id });
    const injection = result.sources.map((s) => ({ url: s.finalUrl, ...detectPromptInjection(s.excerpt) }));

    const answer = body.summarize && result.sources.length > 0
      ? await createResearchAnswer(store, actor, contextualQuestion, result.sources, language)
      : null;
    return NextResponse.json({ ok: true, query, sources: result.sources, blocked: result.blocked, injection, summary: result.summary, answer, approvalRequired: false, discovery: result.discovery });
  } catch (err) {
    if (err instanceof CletusError) {
      const message = err.code === ErrorCodes.RESTRICTED_SECRET_BLOCKED && err.message.includes("credit_card")
        ? "A number in your question or the generated search query looks like a payment card number. Remove or rephrase any long numbers and try again. This can be a false match; no approval is needed."
        : err.message;
      return NextResponse.json({ error: { code: err.code, message } }, { status: err.status });
    }
    throw err;
  }
});
