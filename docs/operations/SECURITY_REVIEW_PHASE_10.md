# Phase 10 — Security review & hardening report (self-assessment)

Date: 2026-12-15 · Scope: web app (Next.js), `@cletus/core`, desktop agent, migrations in `packages/db`.
This is an internal adversarial review run against the codebase and test suite; an external pen-test is still recommended before public launch (open item).

## What was tested adversarially (automated, in `packages/core/src/__tests__/*`)

| Area | Attack / negative case | Result |
|---|---|---|
| Privacy gateway | Sensitive text without approval | Approval required, no provider call (`gateway.test.ts`) |
| Privacy gateway | Restricted secret (API key/token/password) with or without approval | Hard block `RESTRICTED_SECRET_BLOCKED` 422 |
| Privacy gateway | Changed payload after approval (hash mismatch) | `APPROVAL_INVALID`; new approval required |
| Privacy gateway | Consumed / expired approval replay | Rejected (`APPROVAL_CONSUMED` / `APPROVAL_EXPIRED`) |
| Privacy gateway | Disallowed provider | `FORBIDDEN` (allowlist default only `offline`) |
| Privacy gateway | Budget exhausted | `BUDGET_EXHAUSTED` 402 |
| Privacy gateway | Emergency stop active | `EMERGENCY_STOP` 423 for every call |
| Tenant isolation | Trusted user reading owner private memory / files / conversations | `FORBIDDEN` or empty list |
| Identity | Owner self-register closed once an owner exists; invite token hashed, 7-day expiry; suspension revokes sessions | `identity.test.ts` |
| Identity | Repeated failed logins → account lock; IP rate limit on `/api/auth/login` | `hardening.test.ts` |
| SSRF | loopback/private/link-local/metadata IPs, `file:`/`gopher:`/`javascript:`, userinfo in URL, `.local`/`.internal`, non-standard ports | `validateOutboundUrl` blocks all; redirects revalidated (`integrations.test.ts`) |
| SSRF | Redirect to `127.0.0.1` or off-allowlist domain | `SSRF_BLOCKED` |
| Prompt injection | "Ignore previous instructions…" in retrieved pages/files | Detected + wrapped in `<untrusted_source>`; never executed (`integrations.test.ts`, `files.test.ts`) |
| Files | Unsupported/malformed upload, oversize, path traversal in names, owner-only access | `files.test.ts` |
| Devices | Revoked/paused device, credential rotation with 60-min TTL, path escape from roots, unallowlisted app, tampered command signature | `devices.test.ts` |
| Voice | Owner-only clone; missing ownership confirmation rejected; consent record stored; delete removes object | `voice.test.ts` |
| External writes | Calendar/email/GitHub write without approval, after approval replay, after payload tamper, by trusted user lacking scope | `integrations.test.ts` |
| Workflows/agents | Agent requesting owner-only scopes; agent plan needing scope parent lacks; disabled agent | `autonomy.test.ts` |
| Developer workflow | `rm -rf`, `curl | sh`, `sudo`, arbitrary `npx`; push/install/deploy without approval | Denied / approval required (`autonomy.test.ts`) |
| Backup/restore | Tampered backup checksum | Restore refused (`hardening.test.ts`) |
| Retention | Audit events not wiped by default; dry-run deletes nothing | `hardening.test.ts` |

## Defensive controls added in Phase 10
- Login IP rate limit (20/min default, `AUTH_RATE_LIMIT_MAX`) and per-account lockout after 8 failures (5-minute lock).
- Owner emergency stop (`workspace.settings.emergencyStop`) enforced inside `runGateway()` before any provider work.
- Retention scan (dry-run default) with audit-event protection.
- Workspace backup export with SHA-256 checksum + verified restore.
- Provider failover helper that never retries policy/approval/budget errors on another provider.
- Additional response headers: `Content-Security-Policy` (script/style self + inline for Next.js hydration, connect/img self + data/blob), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`.

## Known gaps / residual risks (honest)
- No external penetration test or fuzzing harness has been run in this environment.
- Malware scanning of uploads is not implemented (type/size/quarantine checks only).
- Live Supabase RLS is unverified here (migrations + policies are written; validated only by review, not against a live project).
- Account lockout state is per-process in-memory (resets on deploy); acceptable for single-instance MVP, move to store/Redis for multi-instance.
- Rate limiting is in-memory per instance; edge/CDN rate limiting recommended in cloud mode.
- CSP allows `'unsafe-inline'` for Next.js hydration scripts and inline styles; tighten with nonces when moving to a custom server. In production builds `frame-ancestors 'none'` + `X-Frame-Options: DENY` are sent; non-production builds allow embedding so the workspace live preview can render, while still blocking plugins/objects and restricting `connect-src`.
- Desktop agent installer signing and update channel are documented but not built in this Linux sandbox.
- Dependency audit: resolved. `postcss` (HIGH advisories, plus a moderate transitive one) was pinned to the patched `8.5.35` via a root npm override; `npm audit` now reports **0 vulnerabilities**. Following the Next.js upgrade to **16.5.1**, Vite's `postcss` resolves to the overridden `8.5.35` and Next's own dependency is `postcss` 8.5.23 (no advisories); `npm audit` remains **0 vulnerabilities**.
