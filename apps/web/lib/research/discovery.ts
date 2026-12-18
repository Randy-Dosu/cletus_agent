import { CletusError, ErrorCodes, researchUrls, searchWeb, searchWikipedia, type GatewayActor, type ResearchOptions, type ResearchResult, type Store } from "@cletus/core";

/** Fetch supplied/Wikipedia sources first, then search the web only if none were usable. */
export async function findResearchSources(store: Store, actor: GatewayActor, query: string, urls: string[], language: "en" | "es", opts: ResearchOptions = {}): Promise<ResearchResult & { discovery: "provided" | "wikipedia" | "web" }> {
  let initialUrls = urls;
  let discovery: "provided" | "wikipedia" | "web" = urls.length ? "provided" : "wikipedia";
  if (!initialUrls.length) {
    try { initialUrls = await searchWikipedia(query, language, opts); }
    catch (err) {
      if (err instanceof CletusError && err.code === ErrorCodes.RESTRICTED_SECRET_BLOCKED) throw err;
      initialUrls = [];
    }
  }
  let result: ResearchResult = initialUrls.length
    ? await researchUrls(store, actor, { query, urls: initialUrls }, opts)
    : { query, sources: [], blocked: [], summary: "No sources retrieved." };
  if (!result.sources.length) {
    const webUrls = await searchWeb(query, opts);
    discovery = "web";
    if (webUrls.length) {
      const fallback = await researchUrls(store, actor, { query, urls: webUrls }, opts);
      result = { ...fallback, blocked: [...result.blocked, ...fallback.blocked] };
    }
  }
  return { ...result, discovery };
}
