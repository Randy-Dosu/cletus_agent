import { NextResponse } from "next/server";
import { can, listMemory, Permission, type UserProfile } from "@cletus/core";
import { readJson, withApi } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { getStore } from "@/lib/store";
import { combineHeadlines, effectiveTopics, fetchTopic, selectedTopics, topicsFromMemory, validTopics, type NewsTopic } from "@/lib/news";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Personalized selection is performed here; no memory or profile text goes to the news publisher. */
export const GET = withApi(async () => {
  const { actor, user } = await requirePermission(Permission.CHAT);
  const selected = selectedTopics(user.newsTopics);
  const memories = can(actor, Permission.MEMORY_READ) ? await listMemory(getStore(), actor) : [];
  const remembered = topicsFromMemory(memories);
  const topics = effectiveTopics(selected, remembered);
  const results = await Promise.allSettled(topics.map((topic) => fetchTopic(topic)));
  const headlines = combineHeadlines(results.map((result) => result.status === "fulfilled" ? result.value : []));
  return NextResponse.json({
    selectedTopics: selected,
    rememberedTopics: remembered,
    effectiveTopics: topics,
    headlines,
    unavailable: results.every((result) => result.status === "rejected"),
  }, { headers: { "Cache-Control": "private, no-store" } });
});

export const PATCH = withApi(async (req) => {
  const { user } = await requirePermission(Permission.CHAT);
  const body = await readJson<{ topics?: unknown }>(req);
  if (!validTopics(body.topics)) {
    return NextResponse.json({ error: { code: "validation_error", message: "Select up to five distinct news topics from the available categories." } }, { status: 400 });
  }
  const updated = await getStore().update<UserProfile>("users", user.id, { newsTopics: body.topics as NewsTopic[] });
  return NextResponse.json({ ok: true, selectedTopics: selectedTopics(updated.newsTopics) }, { headers: { "Cache-Control": "private, no-store" } });
});
