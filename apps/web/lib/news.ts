import type { MemoryItem } from "@cletus/core";

export const NEWS_TOPICS = ["world", "africa", "technology", "business", "science", "health", "sports", "entertainment"] as const;
export type NewsTopic = (typeof NEWS_TOPICS)[number];
export const DEFAULT_NEWS_TOPICS: NewsTopic[] = ["world"];
export const MAX_NEWS_HEADLINES = 3;

// Only fixed, public category feeds: no names, memory text or user queries leave Cletus.
export const NEWS_FEEDS: Record<NewsTopic, string> = {
  world: "https://feeds.bbci.co.uk/news/world/rss.xml",
  africa: "https://feeds.bbci.co.uk/news/world/africa/rss.xml",
  technology: "https://feeds.bbci.co.uk/news/technology/rss.xml",
  business: "https://feeds.bbci.co.uk/news/business/rss.xml",
  science: "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml",
  health: "https://feeds.bbci.co.uk/news/health/rss.xml",
  sports: "https://feeds.bbci.co.uk/sport/rss.xml",
  entertainment: "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml",
};

export interface Headline { title: string; url: string; publishedAt: string; topic: NewsTopic; source: string }

export function validTopics(value: unknown): value is NewsTopic[] {
  return Array.isArray(value) && value.length <= 5 && value.every((v) => typeof v === "string" && NEWS_TOPICS.includes(v as NewsTopic)) && new Set(value).size === value.length;
}

export function selectedTopics(value: unknown): NewsTopic[] {
  return validTopics(value) ? value : [];
}

const TOPIC_TERMS: Record<NewsTopic, RegExp> = {
  world: /\b(?:world|global|international|mundo|internacional)\b/i,
  africa: /\b(?:africa|african|ghana|ghanaian|accra|áfrica)\b/i,
  technology: /\b(?:tech|technology|software|computing|tecnolog[ií]a|inform[aá]tica)\b/i,
  business: /\b(?:business|economy|finance|markets|negocios|econom[ií]a|finanzas)\b/i,
  science: /\b(?:science|scientific|space|climate|ciencia|espacio|clima)\b/i,
  health: /\b(?:health|medicine|wellness|salud|medicina)\b/i,
  sports: /\b(?:sport|sports|football|soccer|deporte|deportes|f[uú]tbol)\b/i,
  entertainment: /\b(?:entertainment|music|film|movies|arts|entretenimiento|m[uú]sica|cine)\b/i,
};

/** Only approved, personal preferences with clear positive interest language count. */
export function topicsFromMemory(items: Pick<MemoryItem, "category" | "status" | "scope" | "content" | "expiresAt">[], now = Date.now()): NewsTopic[] {
  const found = new Set<NewsTopic>();
  for (const item of items) {
    if (item.category !== "preference" || item.status !== "active" || item.scope !== "personal") continue;
    if (item.expiresAt && Date.parse(item.expiresAt) <= now) continue;
    const text = item.content.slice(0, 500);
    if (!/\b(?:news|headlines|updates|interested in|follow|like|prefer|enjoy|favourite|favorite|noticias|titulares|actualizaciones|interesa|sigo|gusta|prefiero)\b/i.test(text)) continue;
    if (/\b(?:not interested|prefer not|don't|do not|avoid|dislike|no quiero|no me|evita|sin noticias)\b/i.test(text)) continue;
    for (const topic of NEWS_TOPICS) if (TOPIC_TERMS[topic].test(text)) found.add(topic);
  }
  return [...found];
}

export function effectiveTopics(manual: NewsTopic[], memory: NewsTopic[]): NewsTopic[] {
  const combined = [...new Set([...manual, ...memory])].slice(0, NEWS_TOPICS.length);
  return combined.length ? combined : DEFAULT_NEWS_TOPICS;
}

function textValue(item: string, tag: string): string {
  const content = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i").exec(item)?.[1] || "";
  return content.replace(/^<!\[CDATA\[|\]\]>$/g, "").replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_m, entity: string) => {
    const e = entity.toLowerCase();
    if (e === "amp") return "&";
    if (e === "lt") return "<";
    if (e === "gt") return ">";
    if (e === "quot") return '"';
    if (e === "apos") return "'";
    if (e === "nbsp") return " ";
    const n = e.startsWith("#x") ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  }).trim();
}

/** Extract only title/link/date from the trusted feed host; never render feed HTML. */
export function parseRss(xml: string, topic: NewsTopic, now = Date.now()): Headline[] {
  const headlines: Headline[] = [];
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const item = match[1];
    const title = textValue(item, "title").slice(0, 220);
    const link = textValue(item, "link");
    const publishedAt = new Date(textValue(item, "pubDate"));
    let url: URL;
    try { url = new URL(link); } catch { continue; }
    if (!title || url.protocol !== "https:" || !["www.bbc.co.uk", "www.bbc.com"].includes(url.hostname)) continue;
    if (!Number.isFinite(publishedAt.getTime()) || publishedAt.getTime() > now + 3600_000 || now - publishedAt.getTime() > 7 * 86400_000) continue;
    headlines.push({ title, url: url.href, publishedAt: publishedAt.toISOString(), topic, source: topic === "sports" ? "BBC Sport" : "BBC News" });
    if (headlines.length >= 12) break;
  }
  return headlines.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

const cache = new Map<NewsTopic, { until: number; headlines: Headline[] }>();

export async function fetchTopic(topic: NewsTopic, now = Date.now()): Promise<Headline[]> {
  const cached = cache.get(topic);
  if (cached && cached.until > now) return cached.headlines;
  const res = await fetch(NEWS_FEEDS[topic], { signal: AbortSignal.timeout(6000), headers: { accept: "application/rss+xml, application/xml" }, cache: "no-store" });
  if (!res.ok) throw new Error(`News feed returned ${res.status}`);
  // Bound upstream data even if the publisher changes its feed format.
  const reader = res.body?.getReader();
  if (!reader) throw new Error("News feed did not return a body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 600_000) throw new Error("News feed too large");
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const decoder = new TextDecoder();
  const xml = chunks.map((chunk) => decoder.decode(chunk, { stream: true })).join("") + decoder.decode();
  const headlines = parseRss(xml, topic, now);
  cache.set(topic, { until: now + 10 * 60_000, headlines });
  return headlines;
}

export function combineHeadlines(groups: Headline[][]): Headline[] {
  const seen = new Set<string>();
  const combined: Headline[] = [];
  for (let i = 0; i < 12; i++) {
    for (const group of groups) {
      const story = group[i];
      if (story && !seen.has(story.url)) {
        seen.add(story.url);
        combined.push(story);
      }
      if (combined.length >= MAX_NEWS_HEADLINES) return combined;
    }
  }
  return combined;
}
