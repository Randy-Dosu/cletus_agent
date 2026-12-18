# Optional Cloudflare edge proxy

This Worker is **prepared, not deployed**. The existing Vercel production hostname and routing are unchanged. Once a Cloudflare account and a hostname on a Cloudflare-managed zone are available, an operator can deploy the Worker and attach the explicitly chosen route. `cletusai.vercel.app` is a Vercel-owned hostname and cannot be attached as a Cloudflare zone route by this configuration.

## Behavior

The Worker forwards requests to the fixed `ORIGIN_URL` Vercel origin. Authentication, project data, AI, uploads, APIs, writes, redirects and other logic remain at Vercel. It never takes the origin from request headers or query parameters. Cloudflare implicit upstream caching is disabled. GET requests without cookies, authorization, query strings, range/conditional headers or no-cache directives are eligible for the Workers Cache API **only** under `/_next/static/`; the origin must return HTTP 200, `public` and `immutable`, no cookies, no CDN-specific cache-control header and no unsupported `Vary`. All other responses are marked `private, no-store`. Cache operations failing should not block a successful origin response. Cache entries are local to a Cloudflare data center and have a maximum Worker edge TTL of one day; the origin's client cache header is preserved on hits and misses. An origin response must include positive `s-maxage` or `max-age`; the edge TTL does not exceed that value. Authenticated requests deliberately bypass the shared cache even for static assets.

The Worker does not make private data public, perform auth, rewrite API responses, implement live updates, or execute background AI/GitHub monitoring. Vercel continues to own the application and cron schedule. This is not a replacement for origin authorization, request rate limiting, or WAF rules. Cloudflare Cache API behavior and availability depend on account/runtime settings.

## Before deployment

1. Verify a domain or subdomain is managed by the intended Cloudflare account. Decide on the exact route and configure DNS separately; do not create wildcard routes or change production DNS without approval.
2. Verify `ORIGIN_URL` is the exact Vercel origin (an HTTPS `*.vercel.app` origin, with no path) and does not point back to the Worker. Origin traffic is public internet traffic; this Worker does not protect the origin from direct access.
3. Review session cookie scope, OAuth redirects, callback URLs, CORS, CSP, absolute links, security headers, and Vercel domain configuration for the new hostname. A different hostname may require application and provider changes. In particular, do not route signed-in users until those flows have been tested end to end.
4. Install Wrangler locally through the official Cloudflare tooling and authenticate using Cloudflare's normal secure workflow. Do not put credentials in Git, config files or chat. Run `npx wrangler deploy --dry-run --config apps/edge-worker/wrangler.jsonc`, then deploy only after route/domain approval. The config has `workers_dev: false` and no routes, so it does not activate a hostname by itself.
5. Test on an approved staging hostname: login/logout and MFA, cookies, OAuth callbacks, private APIs, project access isolation, file uploads, SSE/streaming if used, redirects, cron and rollback. Confirm anonymous immutable assets cache; verify cookies, authorization, methods, query strings, ranges, errors, redirects, `Set-Cookie` and private/no-store responses bypass cache. Check the origin and other users never receive cached private data.
6. To roll back, remove the approved Worker route or restore its prior routing in Cloudflare; keep the Vercel origin available. Purge the Worker cache when needed, including before changing the configured origin. Do not infer deployment success from local tests.

Local tests run with the repository's `npm test`. Cloudflare runtime behavior and deployment have not been verified by those tests.
