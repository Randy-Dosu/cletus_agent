import { describe, expect, it, vi } from "vitest";
import { ErrorCodes, MemoryStore, registerOwner, researchUrls, resetRateLimitsForTest, searchWikipedia, toActorForTest } from "../test-helpers";

describe("Wikipedia source discovery", () => {
  it("finds canonical Wikipedia article URLs and sends a minimized query", async () => {
    resetRateLimitsForTest();
    const fetcher = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify({ query: { search: [{ title: "Solar power" }, { title: "Energy transition" }] } }), { status: 200, headers: { "content-type": "application/json" } }));
    const urls = await searchWikipedia("solar power for alice@example.com", "en", { fetcher });
    expect(urls).toEqual(["https://en.wikipedia.org/wiki/Solar_power", "https://en.wikipedia.org/wiki/Energy_transition"]);
    expect(String(fetcher.mock.calls[0][0])).not.toContain("alice%40example.com");
  });

  it("blocks secrets before any external request", async () => {
    const fetcher = vi.fn();
    const secret = ["sk", "proj", "B".repeat(30)].join("-");
    await expect(searchWikipedia(`search ${secret}`, "en", { fetcher })).rejects.toMatchObject({ code: ErrorCodes.RESTRICTED_SECRET_BLOCKED });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects API errors instead of inventing results", async () => {
    resetRateLimitsForTest();
    const fetcher = vi.fn(async () => new Response("unavailable", { status: 503, headers: { "content-type": "text/plain" } }));
    await expect(searchWikipedia("solar power", "es", { fetcher })).rejects.toThrow("Wikipedia search is unavailable");
  });

  it("keeps source gateway protections and selects relevant passages", async () => {
    resetRateLimitsForTest();
    const store = new MemoryStore();
    const owner = await registerOwner(store, { email: "o@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
    const actor = await toActorForTest(store, owner.user.id);
    const fetcher = vi.fn(async () => new Response("<title>Energy</title><p>Introduction contains background details about this subject for the reader.</p><p>Solar power produces electricity from sunlight and is a form of renewable energy.</p>", { status: 200, headers: { "content-type": "text/html" } }));
    const result = await researchUrls(store, actor, { query: "solar power", urls: ["https://example.com/energy", "http://127.0.0.1/"] }, { fetcher, fetchRobots: false });
    expect(result.sources[0].excerpt).toContain("Solar power produces electricity");
    expect(result.blocked).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("accepts larger research pages while keeping a bounded response size", async () => {
    resetRateLimitsForTest();
    const store = new MemoryStore();
    const owner = await registerOwner(store, { email: "large@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
    const actor = await toActorForTest(store, owner.user.id);
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const oversized = String(input).includes("oversized");
      const content = "<p>Solar power is renewable energy and this is a useful source for the reader.</p>" + " ".repeat(oversized ? 16 * 1024 * 1024 : 9 * 1024 * 1024);
      return new Response(content, { headers: { "content-type": "text/html" } });
    });
    const result = await researchUrls(store, actor, { query: "solar power", urls: ["https://example.com/large", "https://example.com/oversized"] }, { fetcher, fetchRobots: false });
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].excerpt).toContain("Solar power");
    expect(result.blocked).toHaveLength(1);
    expect(result.blocked[0].reason).toContain("size limit");
  });

});
