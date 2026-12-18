import { describe, expect, it, vi } from "vitest";
import { handleRequest } from "../worker.mjs";

const env = { ORIGIN_URL: "https://cletusai.vercel.app" };
const asset = "https://edge.example.org/_next/static/chunks/app-abc123.js";
function setup(response = new Response("asset", { status: 200, headers: { "cache-control": "public, max-age=31536000, immutable", "content-type": "application/javascript" } })) {
  let saved: Response | undefined;
  const cache = { match: vi.fn(async () => saved?.clone()), put: vi.fn(async (_key: Request, res: Response) => { saved = res.clone(); }) };
  const fetch = vi.fn(async () => response.clone());
  const tasks: Promise<unknown>[] = [];
  const ctx = { waitUntil: (task: Promise<unknown>) => tasks.push(task) };
  return { cache, fetch, ctx, tasks };
}

describe("Cloudflare edge proxy", () => {
  it("caches eligible public immutable assets without extending the client cache policy", async () => {
    const f = setup();
    const first = await handleRequest(new Request(asset, { headers: { "x-injected": "bad" } }), env, f.ctx, f);
    await Promise.all(f.tasks);
    expect(await first.text()).toBe("asset"); expect(f.cache.put).toHaveBeenCalledTimes(1);
    expect(new URL(f.fetch.mock.calls[0][0].url).host).toBe("cletusai.vercel.app");
    expect(f.fetch.mock.calls[0][0].headers.has("x-injected")).toBe(false);
    const second = await handleRequest(new Request(asset), env, f.ctx, f);
    expect(f.fetch).toHaveBeenCalledTimes(1);
    expect(second.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(second.headers.has("x-cletus-original-cache-control")).toBe(false);
  });
  it.each([
    ["cookie", { headers: { cookie: "session=abc" } }], ["authorization", { headers: { authorization: "Bearer test" } }],
    ["range", { headers: { range: "bytes=0-10" } }], ["conditional", { headers: { "if-none-match": "abc" } }],
    ["client no-cache", { headers: { "cache-control": "no-cache" } }],
  ])("bypasses shared cache for %s requests", async (_name, init) => {
    const f = setup(); const req = new Request(asset, init);
    const result = await handleRequest(req, env, f.ctx, f);
    expect(f.cache.match).not.toHaveBeenCalled(); expect(f.cache.put).not.toHaveBeenCalled();
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(f.fetch.mock.calls[0][0].headers.get("cookie")).toBe(req.headers.get("cookie"));
  });
  it("never caches dynamic URLs, query strings or writes and forwards their body", async () => {
    const f = setup();
    for (const request of [new Request("https://edge.example.org/api/projects"), new Request(`${asset}?v=1`), new Request("https://edge.example.org/api/projects", { method: "POST", headers: { cookie: "sid=123" }, body: "hello" })]) {
      const response = await handleRequest(request, env, f.ctx, f);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(f.cache.put).not.toHaveBeenCalled(); expect(f.cache.match).not.toHaveBeenCalled();
    const sent = f.fetch.mock.calls[2][0]; expect(sent.method).toBe("POST"); expect(await sent.text()).toBe("hello"); expect(sent.headers.get("cookie")).toBe("sid=123");
  });
  it.each([
    ["set-cookie", { "cache-control": "public, max-age=100, immutable", "set-cookie": "sid=secret" }],
    ["private", { "cache-control": "private, max-age=100, immutable" }],
    ["CDN-specific policy", { "cache-control": "public, max-age=100, immutable", "cdn-cache-control": "private, no-store" }],
    ["zero freshness", { "cache-control": "public, max-age=0, immutable" }],
    ["vary cookie", { "cache-control": "public, max-age=100, immutable", vary: "cookie" }],
    ["missing immutable", { "cache-control": "public, max-age=100" }],
  ])("does not store %s responses", async (_name, headers) => {
    const f = setup(new Response("no", { status: 200, headers }));
    const result = await handleRequest(new Request(asset), env, f.ctx, f);
    expect(result.headers.get("cache-control")).toBe("private, no-store"); expect(f.cache.put).not.toHaveBeenCalled();
  });
  it("rejects unsafe origins and network-path requests without fetching", async () => {
    const f = setup();
    for (const origin of ["http://cletusai.vercel.app", "https://evil.example", "https://cletusai.vercel.app/path", "https://edge.example.org"]) {
      const res = await handleRequest(new Request(asset), { ORIGIN_URL: origin }, f.ctx, f);
      expect(res.status).toBe(502);
    }
    const res = await handleRequest(new Request("https://edge.example.org//evil.example/path"), env, f.ctx, f);
    expect(res.status).toBe(502); expect(f.fetch).not.toHaveBeenCalled();
  });
  it("fails open to the origin when edge cache lookup fails", async () => {
    const f = setup(); f.cache.match.mockRejectedValueOnce(new Error("down"));
    const result = await handleRequest(new Request(asset), env, f.ctx, f);
    expect(result.status).toBe(200); expect(f.fetch).toHaveBeenCalledTimes(1);
  });
});

it("returns a no-store gateway error when origin fetch fails", async () => {
  const f = setup(); f.fetch.mockRejectedValueOnce(new Error("unavailable"));
  const res = await handleRequest(new Request("https://edge.example.org/api/projects"), env, f.ctx, f);
  expect(res.status).toBe(502); expect(res.headers.get("cache-control")).toBe("no-store");
});

it("does not cache redirects or error responses", async () => {
  for (const status of [301, 404, 500]) {
    const f = setup(new Response("error", { status, headers: { "cache-control": "public, max-age=100, immutable" } }));
    const res = await handleRequest(new Request(asset), env, f.ctx, f);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(f.cache.put).not.toHaveBeenCalled();
  }
});
