import { NextResponse } from "next/server";
import {
  CletusError,
  Permission,
  detectPromptInjection,
  researchUrls,
  searchWikipedia,
} from "@cletus/core";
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
  const body = await readJson<{ query?: string; urls?: string[]; summarize?: boolean; language?: "en" | "es" }>(req);
  const query = (body.query || "").trim();
  let urls = Array.isArray(body.urls) ? body.urls : [];
  if (!query) return NextResponse.json({ error: { code: "validation_error", message: "query is required" } }, { status: 400 });
  const allowlist = (process.env.RESEARCH_ALLOWED_DOMAINS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const store = getStore();
  try {
    const discovered = urls.length === 0;
    if (discovered) {
      urls = await searchWikipedia(query, body.language === "es" ? "es" : "en", { allowedDomains: allowlist.length ? allowlist : undefined, store, workspaceId: actor.workspaceId, actorId: actor.id });
      if (!urls.length) return NextResponse.json({ ok: true, query, sources: [], blocked: [], injection: [], summary: "No Wikipedia results found.", answer: null, approvalRequired: false, discovery: "wikipedia" });
    }
    const result = await researchUrls(store, actor, { query, urls }, { allowedDomains: allowlist.length ? allowlist : undefined, store, workspaceId: actor.workspaceId, actorId: actor.id });
    const injection = result.sources.map((s) => ({ url: s.finalUrl, ...detectPromptInjection(s.excerpt) }));

    const answer = body.summarize && result.sources.length > 0
      ? await createResearchAnswer(store, actor, query, result.sources, body.language === "es" ? "es" : "en")
      : null;
    return NextResponse.json({ ok: true, query, sources: result.sources, blocked: result.blocked, injection, summary: result.summary, answer, approvalRequired: false, discovery: discovered ? "wikipedia" : "provided" });
  } catch (err) {
    if (err instanceof CletusError) {
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status });
    }
    throw err;
  }
});
