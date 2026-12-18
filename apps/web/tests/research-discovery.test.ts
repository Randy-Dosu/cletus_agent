import { describe, expect, it, vi } from "vitest";
import { ErrorCodes, MemoryStore, registerOwner, resetRateLimitsForTest, searchWeb, type GatewayActor } from "@cletus/core";
import { findResearchSources } from "../lib/research/discovery";

async function setup() {
  resetRateLimitsForTest();
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "discover@example.org", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor: GatewayActor = { id: owner.user.id, workspaceId: owner.workspace.id, role: "owner", permissions: [] };
  return { store, actor };
}

describe("research web fallback", () => {
  it("searches the web and fetches result pages when Wikipedia returns no sources", async () => {
    const { store, actor } = await setup();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("w/api.php")) return new Response(JSON.stringify({ query: { search: [] } }), { headers: { "content-type": "application/json" } });
      if (url.includes("lite.duckduckgo.com")) return new Response('<a rel="nofollow" href="https://example.com/article" class="result-link">Article</a><a class="result-link" href="http://127.0.0.1/private">Unsafe</a>', { headers: { "content-type": "text/html" } });
      return new Response("<title>Energy</title><p>Solar power is a renewable energy source that produces electricity from sunlight.</p>", { headers: { "content-type": "text/html" } });
    });
    const result = await findResearchSources(store, actor, "solar power", [], "en", { fetcher, fetchRobots: false });
    expect(result.discovery).toBe("web");
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].excerpt).toContain("Solar power");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("falls back for inaccessible supplied URLs, but does not search when a source is retrieved", async () => {
    const { store, actor } = await setup();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("w/api.php")) return new Response(JSON.stringify({ query: { search: [] } }), { headers: { "content-type": "application/json" } });
      if (url.includes("lite.duckduckgo.com")) return new Response('<a class="result-link" href="https://public.example/">Page</a>', { headers: { "content-type": "text/html" } });
      if (url.includes("fail.example")) return new Response("missing", { status: 404, headers: { "content-type": "text/plain" } });
      return new Response("<p>A useful and sufficiently long public source about the history of energy.</p>", { headers: { "content-type": "text/html" } });
    });
    const fallback = await findResearchSources(store, actor, "energy", ["https://fail.example/"], "en", { fetcher, fetchRobots: false });
    expect(fallback.discovery).toBe("web"); expect(fallback.sources).toHaveLength(1); expect(fallback.blocked).toHaveLength(1);
    fetcher.mockClear();
    const supplied = await findResearchSources(store, actor, "energy", ["https://public.example/"], "en", { fetcher, fetchRobots: false });
    expect(supplied.discovery).toBe("provided"); expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("minimizes search queries and blocks secrets and unsafe or unallowed destinations", async () => {
    resetRateLimitsForTest();
    const fetcher = vi.fn(async () => new Response('<a href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fallowed.example%2Farticle%3Fa%3D1%26b%3D2" class="result-link">Allowed</a><a class="result-link" href="http://127.0.0.1/">Private</a><a class="result-link" href="https://other.example/">Other</a>', { headers: { "content-type": "text/html" } }));
    const urls = await searchWeb("solar alice@example.com", { fetcher, allowedDomains: ["lite.duckduckgo.com", "allowed.example"] });
    expect(urls).toEqual(["https://allowed.example/article?a=1&b=2"]);
    expect(String(fetcher.mock.calls[0]?.[0])).not.toContain("alice%40example.com");
    const secret = ["sk", "proj", "B".repeat(30)].join("-");
    await expect(searchWeb(`search ${secret}`, { fetcher })).rejects.toMatchObject({ code: ErrorCodes.RESTRICTED_SECRET_BLOCKED });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("research discovery resilience", () => {
  it("retries a shorter Wikipedia search and fetches its real source", async () => {
    const { store, actor } = await setup();
    const requests: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/w/api.php") {
        requests.push(url.searchParams.get("srsearch") || "");
        return new Response(JSON.stringify({ query: { search: requests.length === 1 ? [] : [{ title: "Solar power" }] } }), { headers: { "content-type": "application/json" } });
      }
      return new Response("<title>Solar power</title><p>Solar power produces electricity from sunlight and is renewable energy.</p>", { headers: { "content-type": "text/html" } });
    });
    const result = await findResearchSources(store, actor, "solar power renewable energy economics policy Ghana", [], "en", { fetcher, fetchRobots: false });
    expect(requests).toEqual(["solar power renewable energy economics policy Ghana", "solar power renewable energy economics"]);
    expect(result.discovery).toBe("wikipedia");
    expect(result.sources[0].excerpt).toContain("Solar power produces");
  });

  it("returns an actionable empty result when search services fail without losing blocked URLs", async () => {
    const { store, actor } = await setup();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("fail.example")) return new Response("missing", { status: 404, headers: { "content-type": "text/plain" } });
      return new Response("unavailable", { status: 503, headers: { "content-type": "text/plain" } });
    });
    const result = await findResearchSources(store, actor, "solar energy", ["https://fail.example/"], "en", { fetcher, fetchRobots: false });
    expect(result.sources).toEqual([]);
    expect(result.blocked).toHaveLength(1);
    expect(result.summary).toContain("unavailable");
  });
});
