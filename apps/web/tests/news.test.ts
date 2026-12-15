import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_NEWS_HEADLINES, NEWS_FEEDS, combineHeadlines, effectiveTopics, fetchTopic, parseRss, selectedTopics, topicsFromMemory, validTopics,
} from "../lib/news";

const now = new Date("2026-12-15T13:00:00Z").getTime();
const memory = (content: string, patch: Record<string, unknown> = {}) => ({
  content, category: "preference", status: "active", scope: "personal", expiresAt: null, ...patch,
} as Parameters<typeof topicsFromMemory>[0][number]);
const item = (title: string, url: string, date = "Tue, 15 Dec 2026 12:00:00 GMT") =>
  `<item><title><![CDATA[${title}]]></title><link>${url.replaceAll("&", "&amp;")}</link><pubDate>${date}</pubDate></item>`;

// This fixture reflects the publisher's RSS structure without relying on a live network during CI.
describe("personalized news", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("validates editable user topics and combines those with approved remembered interests", () => {
    expect(validTopics(["world", "technology"])).toBe(true);
    for (const invalid of [["world", "world"], ["weather"], ["world", 3], ["world", "africa", "science", "health", "sports", "business"], "world"]) {
      expect(validTopics(invalid)).toBe(false);
    }
    expect(selectedTopics(["bogus"])).toEqual([]);
    const remembered = topicsFromMemory([
      memory("I follow Ghana news"), memory("I prefer football"),
      memory("I like technology news", { status: "proposed" }),
      memory("I like science headlines", { status: "archived" }),
      memory("I follow business news", { scope: "project" }),
      memory("I like health news", { category: "fact" }),
      memory("I follow music news", { expiresAt: "2026-01-01T00:00:00Z" }),
      memory("I do not like sports headlines"), memory("I prefer not to see health news"),
    ], now);
    expect(remembered).toEqual(["africa", "sports"]);
    expect(effectiveTopics(["technology"], remembered)).toEqual(["technology", "africa", "sports"]);
    expect(effectiveTopics([], [])).toEqual(["world"]);
  });

  it("extracts recent text-only BBC stories, rejecting unsafe links and stale or future dates", () => {
    const xml = `<rss><channel>${item("Politics &amp; science", "https://www.bbc.co.uk/news/articles/abc?at_medium=RSS&at_campaign=rss")}${item("Bad link", "https://evil.example/story")}${item("Unsafe scheme", "javascript:alert(1)")}${item("Old", "https://www.bbc.co.uk/news/old", "Mon, 01 Dec 2026 10:00:00 GMT")}${item("Future", "https://www.bbc.co.uk/news/future", "Wed, 16 Dec 2026 10:00:00 GMT")}</channel></rss>`;
    expect(parseRss(xml, "world", now)).toEqual([{
      title: "Politics & science", url: "https://www.bbc.co.uk/news/articles/abc?at_medium=RSS&at_campaign=rss",
      publishedAt: "2026-12-15T12:00:00.000Z", source: "BBC News", topic: "world",
    }]);
  });

  it("fetches only fixed category feeds, caches results, and interleaves without duplicate links", async () => {
    const mock = vi.fn(async () => new Response(`<rss>${item("Headline", "https://www.bbc.co.uk/news/articles/abc")}</rss>`, { status: 200 }));
    vi.stubGlobal("fetch", mock);
    const a = await fetchTopic("science", now);
    const b = await fetchTopic("science", now + 1000);
    expect(a).toEqual(b);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0][0]).toBe(NEWS_FEEDS.science);
    expect(combineHeadlines([a, b])).toHaveLength(1);
    const many = Array.from({ length: 10 }, (_, i) => ({ ...a[0], url: `${a[0].url}/${i}` }));
    expect(MAX_NEWS_HEADLINES).toBe(3);
    expect(combineHeadlines([many])).toHaveLength(MAX_NEWS_HEADLINES);
    const other = many.map((story, i) => ({ ...story, topic: "sports" as const, url: `${story.url}/sports/${i}` }));
    expect(combineHeadlines([many, other]).map((story) => story.url)).toEqual([many[0].url, other[0].url, many[1].url]);
  });

  it("reports failed feeds rather than showing invented headlines", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("unavailable", { status: 503 })));
    await expect(fetchTopic("health", now)).rejects.toThrow("503");
  });
});
