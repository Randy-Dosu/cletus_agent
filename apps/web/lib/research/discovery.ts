import { CletusError, ErrorCodes, researchUrls, searchWeb, searchWikipedia, type GatewayActor, type ResearchOptions, type ResearchResult, type Store } from "@cletus/core";

/** Fetch supplied/Wikipedia sources first, then search the web only if none were usable. */
export async function findResearchSources(store: Store, actor: GatewayActor, query: string, urls: string[], language: "en" | "es", opts: ResearchOptions = {}): Promise<ResearchResult & { discovery: "provided" | "wikipedia" | "web" }> {
  let discovery: "provided" | "wikipedia" | "web" = urls.length ? "provided" : "wikipedia";
  let result: ResearchResult = { query, sources: [], blocked: [], summary: "No sources retrieved." };
  let searchFailed = false;

  if (urls.length) {
    result = await researchUrls(store, actor, { query, urls }, opts);
    if (result.sources.length) return { ...result, discovery };
  }

  // Search engines can reject complex questions or be temporarily unavailable. Try a
  // shorter, broader Wikipedia query after the precise one, without fabricating sources.
  const words = query.trim().split(/\s+/);
  const wikipediaQueries = [...new Set([query, words.slice(0, 5).join(" ")])];
  for (const candidate of wikipediaQueries) {
    try {
      const found = await searchWikipedia(candidate, language, opts);
      if (!found.length) continue;
      const fetched = await researchUrls(store, actor, { query, urls: found }, opts);
      result = { ...fetched, blocked: [...result.blocked, ...fetched.blocked] };
      if (result.sources.length) return { ...result, discovery: "wikipedia" };
    } catch (err) {
      if (err instanceof CletusError && err.code === ErrorCodes.RESTRICTED_SECRET_BLOCKED) throw err;
      searchFailed = true;
    }
  }

  try {
    const webUrls = await searchWeb(query, opts);
    discovery = "web";
    if (webUrls.length) {
      const fallback = await researchUrls(store, actor, { query, urls: webUrls }, opts);
      result = { ...fallback, blocked: [...result.blocked, ...fallback.blocked] };
    }
  } catch (err) {
    if (err instanceof CletusError && err.code === ErrorCodes.RESTRICTED_SECRET_BLOCKED) throw err;
    searchFailed = true;
  }
  if (!result.sources.length && searchFailed) {
    result.summary = "Search services were unavailable or no accessible sources were found. Try again or add source URLs.";
  }
  return { ...result, discovery };
}
