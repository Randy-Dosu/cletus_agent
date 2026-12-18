/**
 * Optional Cloudflare Worker reverse proxy for Cletus.
 * Only explicitly public, immutable Next.js assets are eligible for shared caching.
 * Authentication, authorization, API processing and all writes remain at the origin.
 */
const NEXT_STATIC = /^\/_next\/static\/[A-Za-z0-9_./-]+\.(?:js|css|woff2?|ttf|otf|png|jpe?g|webp|avif|svg|ico)$/;
const CACHE_SECONDS = 86400;

function originFor(request, env) {
  // A deployment variable, never an incoming header/query parameter, selects the origin.
  let origin;
  try { origin = new URL(env.ORIGIN_URL); } catch { throw new Error("ORIGIN_URL must be a valid HTTPS origin"); }
  if (origin.protocol !== "https:" || !origin.hostname.endsWith(".vercel.app") || origin.username || origin.password || origin.port || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("ORIGIN_URL must be an HTTPS Vercel origin without a path");
  }
  const incoming = new URL(request.url);
  if (incoming.hostname.toLowerCase() === origin.hostname.toLowerCase()) throw new Error("Worker hostname must differ from the origin");
  const target = new URL(incoming.pathname + incoming.search, origin);
  // An incoming //path must remain a path, never a network-path URL or open proxy.
  if (target.origin !== origin.origin) throw new Error("Invalid request path");
  return target;
}

function eligibleRequest(request) {
  const url = new URL(request.url);
  return request.method === "GET" && !url.search && !url.pathname.includes("%") && !url.pathname.includes("//") &&
    NEXT_STATIC.test(url.pathname) && !request.headers.has("cookie") && !request.headers.has("authorization") &&
    !request.headers.has("range") && !request.headers.has("if-range") &&
    !request.headers.has("if-none-match") && !request.headers.has("if-modified-since") &&
    !/\b(?:no-cache|no-store|max-age\s*=\s*0)\b/i.test(request.headers.get("cache-control") || "") &&
    !/\bno-cache\b/i.test(request.headers.get("pragma") || "");
}

function freshness(response) {
  const cc = response.headers.get("cache-control") || "";
  const match = cc.match(/(?:^|,)\s*s-maxage\s*=\s*(\d+)/i) || cc.match(/(?:^|,)\s*max-age\s*=\s*(\d+)/i);
  return match ? Math.min(Number(match[1]), CACHE_SECONDS) : 0;
}

function eligibleResponse(response) {
  const cc = response.headers.get("cache-control") || "";
  const vary = response.headers.get("vary") || "";
  return freshness(response) > 0 && response.status === 200 && !response.headers.has("set-cookie") && !response.headers.has("x-middleware-set-cookie") &&
    !["cdn-cache-control", "cloudflare-cdn-cache-control", "vercel-cdn-cache-control"].some((header) => response.headers.has(header)) &&
    /(?:^|,)\s*public\s*(?:,|$)/i.test(cc) && /(?:^|,)\s*immutable\s*(?:,|$)/i.test(cc) &&
    !/(?:^|,)\s*(?:private|no-store|no-cache)\b/i.test(cc) &&
    (!vary || vary.split(",").every((v) => v.trim().toLowerCase() === "accept-encoding"));
}

function privateResponse(response) {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "private, no-store");
  headers.delete("cdn-cache-control");
  headers.delete("cloudflare-cdn-cache-control");
  headers.delete("vercel-cdn-cache-control");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** runtime is injectable for tests; it is not controlled by HTTP clients. */
export async function handleRequest(request, env, ctx, runtime = {}) {
  let target;
  try { target = originFor(request, env); } catch { return new Response("Edge origin configuration error", { status: 502, headers: { "cache-control": "no-store" } }); }
  const fetcher = runtime.fetch || fetch;
  const candidate = eligibleRequest(request);
  // Cache keys contain only the public Worker URL, never session headers or user data.
  const cacheKey = candidate ? new Request(request.url, { method: "GET" }) : null;
  const cache = runtime.cache || globalThis.caches?.default;
  if (candidate && cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached && eligibleResponse(cached)) {
        const headers = new Headers(cached.headers);
        const original = headers.get("x-cletus-original-cache-control");
        headers.delete("x-cletus-original-cache-control");
        if (original) headers.set("cache-control", original);
        return new Response(cached.body, { status: cached.status, statusText: cached.statusText, headers });
      }
    } catch { /* serve from origin */ }
  }

  let upstream;
  if (candidate) {
    // Do not forward attacker-controlled headers on a potentially shared cache fill.
    upstream = new Request(target, { method: "GET", headers: { accept: "*/*" }, redirect: "manual" });
  } else {
    // Preserve method, body, cookies and authorization for origin-side auth and routing.
    const headers = new Headers(request.headers);
    headers.delete("host");
    upstream = new Request(target, { method: request.method, headers, body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body, redirect: "manual", ...(request.method !== "GET" && request.method !== "HEAD" ? { duplex: "half" } : {}) });
  }
  // Disable Cloudflare's implicit upstream cache; our explicit Cache API policy is narrower.
  let response;
  try { response = await fetcher(upstream, { cf: { cacheEverything: false, cacheTtl: 0 } }); }
  catch { return new Response("Origin unavailable", { status: 502, headers: { "cache-control": "no-store" } }); }
  if (!candidate || !eligibleResponse(response)) return privateResponse(response);
  if (cache) {
    // Cap edge freshness without extending the origin's browser cache policy.
    const headers = new Headers(response.headers);
    headers.set("x-cletus-original-cache-control", response.headers.get("cache-control"));
    headers.set("cache-control", `public, max-age=${freshness(response)}, immutable`);
    const cacheResponse = new Response(response.clone().body, { status: response.status, statusText: response.statusText, headers });
    const write = Promise.resolve().then(() => cache.put(cacheKey, cacheResponse)).catch(() => undefined);
    if (ctx?.waitUntil) ctx.waitUntil(write); else await write;
  }
  return response;
}

export default { fetch: handleRequest };
