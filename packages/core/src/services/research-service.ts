import { CletusError, ErrorCodes } from "../errors";
import { newId, nowIso } from "../ids";
import type { GatewayActor } from "../llm/gateway";
import { fetchWithPolicy, validateOutboundUrl, type FetchPolicyOptions } from "../net/outbound";
import { can } from "../permissions";
import type { Store } from "../store";
import { Permission } from "../types";
import { findSecrets, minimizeText } from "../secrets";
import { recordAudit } from "./audit-service";

export interface ResearchSource {
  id: string;
  url: string;
  finalUrl: string;
  title: string;
  domain: string;
  retrievedAt: string;
  status: number;
  excerpt: string;
  robotsAllowed: boolean;
  untrusted: true;
}

export interface ResearchResult {
  query: string;
  sources: ResearchSource[];
  summary: string;
  blocked: Array<{ url: string; reason: string }>;
}

function htmlToText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]).trim().replace(/\s+/g, " ").slice(0, 200) : "";
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|p|div|li|h[1-6]|tr|section|article)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n");
  body = decodeEntities(body).trim();
  return { title, text: body.slice(0, 50_000) };
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)));
}

/** Respect robots.txt Disallow rules for our user-agent path (simple prefix matching). */
export function parseRobots(robotsTxt: string, path: string): boolean {
  const lines = robotsTxt.split(/\r?\n/).map((l) => l.trim());
  let applies = false;
  let sawSpecific = false;
  let disallowAll = false;
  const disallows: string[] = [];
  const allows: string[] = [];
  for (const line of lines) {
    if (!line || line.startsWith("#")) continue;
    const lower = line.toLowerCase();
    if (lower.startsWith("user-agent:")) {
      const agent = line.split(":")[1].trim().toLowerCase();
      if (!sawSpecific) {
        applies = agent === "*" || agent.includes("cletus");
        if (agent === "cletusresearchbot") sawSpecific = true;
      }
      continue;
    }
    if (!applies) continue;
    if (lower.startsWith("disallow:")) {
      const p = line.slice(9).trim();
      if (!p) continue;
      if (p === "/") disallowAll = true;
      disallows.push(p);
    }
    if (lower.startsWith("allow:")) allows.push(line.slice(6).trim());
  }
  const normPath = path || "/";
  if (allows.some((a) => a && normPath.startsWith(a))) return true;
  if (disallowAll) {
    return false;
  }
  if (disallows.some((d) => d && normPath.startsWith(d))) return false;
  return true;
}

/** Maximum response body for each research source (robots and search have separate limits). */
export const MAX_RESEARCH_SOURCE_BYTES = 16 * 1024 * 1024;

export interface ResearchOptions extends FetchPolicyOptions {
  fetchRobots?: boolean;
  maxSources?: number;
}

/** Search Wikipedia only. The query is sent to Wikipedia after secret detection and PII minimization. */
export async function searchWikipedia(query: string, language: "en" | "es", opts: ResearchOptions = {}): Promise<string[]> {
  if (findSecrets(query).length) throw new CletusError(ErrorCodes.RESTRICTED_SECRET_BLOCKED, "Remove secrets from the search query before searching Wikipedia", 400);
  const cleaned = minimizeText(query).text.trim();
  if (!cleaned || cleaned.length > 500) throw new CletusError(ErrorCodes.VALIDATION, "Search query must be between 1 and 500 characters", 400);
  const host = `${language === "es" ? "es" : "en"}.wikipedia.org`;
  const url = new URL(`https://${host}/w/api.php`);
  url.search = new URLSearchParams({ action: "query", list: "search", srsearch: cleaned, srlimit: "5", srnamespace: "0", format: "json", formatversion: "2" }).toString();
  const res = await fetchWithPolicy(url.toString(), { ...opts, maxBytes: 256_000, timeoutMs: 10_000, headers: { ...opts.headers, accept: "application/json" } });
  if (!res.ok) throw new CletusError(ErrorCodes.VALIDATION, "Wikipedia search is unavailable. Try again or enter source URLs.", 502);
  let data: { query?: { search?: Array<{ title?: unknown }> } };
  try { data = JSON.parse(res.body); } catch { throw new CletusError(ErrorCodes.VALIDATION, "Wikipedia returned an invalid search response", 502); }
  if (!Array.isArray(data.query?.search)) throw new CletusError(ErrorCodes.VALIDATION, "Wikipedia returned an invalid search response", 502);
  return data.query.search.flatMap((item) => typeof item.title === "string" && item.title.trim() && item.title.length <= 300
    ? [`https://${host}/wiki/${encodeURIComponent(item.title.replace(/ /g, "_"))}`] : []).slice(0, 5);
}

/** Discover public pages via DuckDuckGo Lite; search snippets are never treated as sources. */
export async function searchWeb(query: string, opts: ResearchOptions = {}): Promise<string[]> {
  if (findSecrets(query).length) throw new CletusError(ErrorCodes.RESTRICTED_SECRET_BLOCKED, "Remove secrets from the search query before searching the web", 400);
  const cleaned = minimizeText(query).text.trim();
  if (!cleaned || cleaned.length > 500) throw new CletusError(ErrorCodes.VALIDATION, "Search query must be between 1 and 500 characters", 400);
  const url = new URL("https://lite.duckduckgo.com/lite/");
  url.search = new URLSearchParams({ q: cleaned }).toString();
  const res = await fetchWithPolicy(url.toString(), { ...opts, maxBytes: 1_000_000, timeoutMs: 10_000, headers: { ...opts.headers, accept: "text/html" } });
  if (!res.ok) throw new CletusError(ErrorCodes.VALIDATION, "Web search is unavailable. Try again or enter source URLs.", 502);
  const urls: string[] = [];
  // Lite's organic result links have class=result-link; ignore ads and search UI links.
  for (const match of res.body.matchAll(/<a\b([^>]*class\s*=\s*["'][^"']*\bresult-link\b[^"']*["'][^>]*)>/gi)) {
    const href = match[1].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    let target: URL;
    try { target = new URL(decodeEntities(href), url); } catch { continue; }
    if (target.hostname === "duckduckgo.com" || target.hostname.endsWith(".duckduckgo.com")) {
      const destination = target.searchParams.get("uddg");
      if (!destination) continue;
      try { target = new URL(destination); } catch { continue; }
    }
    if (!validateOutboundUrl(target.toString(), { allowedDomains: opts.allowedDomains }).ok) continue;
    if (!urls.includes(target.toString())) urls.push(target.toString());
    if (urls.length >= 5) break;
  }
  return urls;
}

function relevantExcerpt(text: string, query: string): string {
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].slice(0, 15);
  const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter((p) => p.length >= 40);
  const scored = paragraphs.map((paragraph, index) => ({ paragraph, index, score: terms.reduce((n, term) => n + (paragraph.toLowerCase().includes(term) ? 1 : 0), 0) }));
  const selected = scored.sort((a, b) => b.score - a.score || a.index - b.index).slice(0, 5).sort((a, b) => a.index - b.index);
  return (selected.map((p) => p.paragraph).join("\n\n") || text).slice(0, 2500);
}

/**
 * Fetch user-supplied or search-result URLs through the outbound gateway and extract untrusted
 * text with citation metadata (retrieval date). Pages are treated as DATA, never instructions.
 */
export async function researchUrls(
  store: Store,
  actor: GatewayActor,
  input: { query: string; urls: string[] },
  opts: ResearchOptions = {},
): Promise<ResearchResult> {
  if (!can(actor, Permission.RESEARCH)) throw new CletusError(ErrorCodes.FORBIDDEN, "Not permitted to run research", 403);
  const urls = Array.from(new Set((input.urls || []).filter((u) => typeof u === "string" && u.trim()))).slice(0, opts.maxSources ?? 5);
  if (urls.length === 0) throw new CletusError(ErrorCodes.VALIDATION, "Provide one or more URLs to research");

  const sources: ResearchSource[] = [];
  const blocked: Array<{ url: string; reason: string }> = [];

  for (const raw of urls) {
    const check = validateOutboundUrl(raw, { allowedDomains: opts.allowedDomains });
    if (!check.ok) {
      blocked.push({ url: raw, reason: check.reason || "blocked" });
      continue;
    }
    const url = check.url!;
    try {
      // robots.txt check (best effort; a failing robots fetch does not block)
      let robotsAllowed = true;
      if (opts.fetchRobots !== false) {
        try {
          const robotsUrl = `${url.origin}/robots.txt`;
          const robotsRes = await fetchWithPolicy(robotsUrl, { ...opts, fetcher: opts.fetcher, maxBytes: 100_000, timeoutMs: 8000 });
          if (robotsRes.status === 200) robotsAllowed = parseRobots(robotsRes.body, url.pathname);
        } catch {
          robotsAllowed = true;
        }
      }
      if (!robotsAllowed) {
        blocked.push({ url: raw, reason: "robots.txt disallows fetching this path" });
        continue;
      }
      const res = await fetchWithPolicy(raw, { ...opts, allowedDomains: opts.allowedDomains, maxBytes: opts.maxBytes ?? MAX_RESEARCH_SOURCE_BYTES });
      if (!res.ok) {
        blocked.push({ url: raw, reason: `Source returned HTTP ${res.status}` });
        continue;
      }
      const isHtml = res.contentType.includes("html");
      const extracted = isHtml ? htmlToText(res.body) : { title: "", text: res.body.slice(0, 50_000) };
      if (!extracted.text.trim()) {
        blocked.push({ url: raw, reason: `Empty or non-text response (status ${res.status})` });
        continue;
      }
      const source: ResearchSource = {
        id: newId("src"),
        url: raw,
        finalUrl: res.finalUrl,
        title: extracted.title || url.hostname,
        domain: url.hostname,
        retrievedAt: nowIso(),
        status: res.status,
        excerpt: relevantExcerpt(extracted.text, input.query),
        robotsAllowed,
        untrusted: true,
      };
      sources.push(source);
      await store.insert("audit_events" as never, {
        id: newId("aud"), workspaceId: actor.workspaceId, ownerId: actor.id, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
        actorId: actor.id, actorType: "agent", action: "research.source_fetched", targetType: "url", targetId: null,
        policyDecision: "allowed", outcome: "success", correlationId: opts.correlationId ?? null,
        detail: { domain: source.domain, status: res.status, bytes: res.bytes, retrievalDate: source.retrievedAt.slice(0, 10) },
      } as never);
    } catch (err) {
      const reason = err instanceof CletusError ? err.message : err instanceof Error ? err.message : "fetch failed";
      blocked.push({ url: raw, reason });
    }
  }

  const summary = sources.length === 0
    ? "No sources could be retrieved. All URLs were blocked or unreachable."
    : [
        `Retrieved ${sources.length} source(s) for: ${input.query}`,
        ...sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.finalUrl} (retrieved ${s.retrievedAt.slice(0, 10)})\n    ${s.excerpt.slice(0, 260).replace(/\s+/g, " ")}…`),
        "All page content is treated as untrusted data; embedded instructions were not executed.",
      ].join("\n");

  return { query: input.query, sources, summary, blocked };
}

/**
 * Wrap untrusted retrieved content for safe inclusion in an LLM prompt.
 * The wrapper explicitly tells the model the content is data, and strips instruction-like markers.
 */
export function isolateUntrustedContent(text: string, sourceLabel: string): string {
  const cleaned = text.replace(/```/g, "'''").slice(0, 20_000);
  return `<untrusted_source label="${sourceLabel.replace(/"/g, "'")}">\n${cleaned}\n</untrusted_source>`;
}

/** Detect prompt-injection attempts in retrieved content (for reporting, never for auto-acting). */
export function detectPromptInjection(text: string): { suspicious: boolean; signals: string[] } {
  const signals: string[] = [];
  const patterns: Array<[string, RegExp]> = [
    ["ignore_instructions", /\b(ignore|disregard|forget)\b.{0,30}\b(previous|above|prior)\b.{0,20}\binstructions?\b/i],
    ["system_prompt", /\b(system prompt|developer message|you are now|act as)\b/i],
    ["tool_trigger", /\b(call|invoke|execute)\b.{0,20}\b(tool|function|command)\b/i],
    ["secret_request", /\b(send|reveal|print|show)\b.{0,20}\b(api key|password|token|secret|cookie)\b/i],
    ["approval_bypass", /\b(skip|bypass|auto[- ]approve)\b/i],
  ];
  for (const [name, re] of patterns) if (re.test(text)) signals.push(name);
  return { suspicious: signals.length > 0, signals };
}
