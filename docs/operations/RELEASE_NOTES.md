# Release notes

## v1.0.0 — MVP (M1–M8) — 2026-12-15

**Highlights**
- **Identity & workspace:** owner self-registration (closed after first owner), invites for up to 5 trusted users (hashed 7-day tokens, narrow permissions), TOTP MFA with recovery codes, session revocation via suspension, project membership.
- **Privacy-gated assistant:** chat with history/export/delete, `approve_sensitive` privacy gateway (classify → secret hard-block → PII minimisation → provider allowlist → budget → approval bound to HMAC action hash + 15-minute expiry), approval inbox with two-step approve + execute, audit view, offline deterministic provider by default, OpenAI/Anthropic/OpenRouter adapters.
- **Durable work:** tasks with plan/steps, durable job queue (idempotency keys, exponential backoff, max attempts), cancellation, progress.
- **Files (M7):** upload → validate → quarantine → process; PDF/DOCX/TXT/MD/CSV/JSON/ZIP parsing; chunks with page/section citations; keyword retrieval with snippets; ask/summarize via gateway; 10 MB/file, 500 MB/user; owner-only access; deletion propagation; export.
- **Memory & tasks (M5):** user-controlled memory (propose/dedupe/approve/edit/expire/delete/export), scheduled tasks with due dates, priority, recurrence, delegation to project members, reminder scheduler with idempotent delivery, timezone-aware quiet hours, email outbox, daily briefings.
- **Voice (M-voice):** browser STT/TTS with visible recording + stop, EN/ES detection, transcript summaries through the gateway, owner-only voice sample upload with explicit consent record and deletion.
- **Desktop agent (M-windows):** outbound-only local agent, device registration, 60-minute rotated credentials, HMAC-signed expiring commands, root allowlist with symlink checks, app allowlist, no arbitrary shell, pause/revoke/kill switch.
- **Integrations & research:** connector SDK (OAuth code flow with signed state, encrypted token bundles, refresh-token rotation, revoke), Google Calendar (read + approval-gated create), Gmail (read + approval-gated send), GitHub (read + approval-gated issue/comment), SSRF-hardened outbound gateway (private/loopback/link-local/metadata blocks, redirect revalidation, per-domain rate limits, size/time caps), research workspace with robots.txt respect, untrusted-content isolation, prompt-injection detection and citations, project boards.
- **Autonomy & collaboration:** 12 specialized agent roles with deterministic routing; scopes always intersected with the parent and owner-only scopes stripped; workflows with templates, checkpoints, step/LLM/time budgets, dry-run, resume and interruption recovery; reviewer roles; decision-support reports; policy simulation; safe developer workflow (allowlisted tests; install/push/deploy exact approval; forbidden patterns blocked; diff summaries).
- **Hardening:** login IP rate limit + account lockout, owner emergency stop (enforced inside the gateway), retention scan (dry-run default, audit protected), checksummed backup/restore, cost/latency metrics, CSP + security headers.
- **Operations:** operations snapshot with alerts, anomalous action review, change-control registry (ADR required for policy changes), success metric definitions, runbooks.

**Known limitations**
- Voice cloning and live WebRTC voice are not enabled (browser speech only); provider-side cloning requires owner validation.
- Malware scanning of uploads not implemented (type/size/quarantine only).
- WhatsApp/Instagram personal-account automation intentionally not offered (requires business API eligibility).
- Browser automation is not included; desktop app is a headless Node agent (Electron shell and Windows installer signing pending a Windows build environment).
- Supabase schema applied and verified live (`0001`–`0004`: 31 tables with RLS enabled+forced, 47 policies, 5 private buckets); an external penetration test is still pending. Object storage uses Supabase Storage REST in cloud mode and local disk in demo mode.
- **Next.js 16.5.1** (upgraded from 15.5.29): builds on Turbopack by default, requires Node 20.9+, React 19. API routes were already `params`-async via `withApi`; the app has no middleware and no `next/image` usage, so no source changes were needed. Next 16's auto-generated agent/upgrade notes are disabled in `next.config.mjs` (`agentRules: false`, `experimental.agentUpgrade: false`).
- `npm audit` currently reports **0 vulnerabilities** (patched `postcss` 8.5.35 pinned via a root npm override for Vite; Next 16's own `postcss` 8.5.23 is clean).
- Security headers in non-production builds allow same-origin preview embedding; production builds send `frame-ancestors 'none'` and `X-Frame-Options: DENY`.

**Upgrade / rollback**
- Migrations `0001`–`0004` are additive. Rollback = redeploy the previous commit (no destructive down-migrations).
- Desktop agent: when a signed installer/update channel exists, publish version + checksum here; the agent reports `agentVersion` on every heartbeat.
