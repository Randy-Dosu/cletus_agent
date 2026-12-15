# Cletus Implementation Status

Tracks what is actually implemented in code per phase, with honest gaps. Spec documents remain the source of requirements.

| Phase | Status | Notes |
|---|---|---|
| 0 Discovery | Baseline recorded | `docs/phase-00/*`, ADR-10..14 proposed (pending owner acceptance) |
| 1 Foundation | Pending | |
| 2 Identity & data | Implemented (demo store + adapters) | Owner + trusted users, invitations (max 5), TOTP MFA, sessions, projects, audit, RLS migrations (`packages/db`), private buckets, Supabase store adapter. Lacks live Supabase validation in this sandbox. |
| 3 Core assistant | Implemented (demo + provider adapters) | Chat, conversations, `approve_sensitive` privacy gateway (classify, secret block, minimise, budgets, allowlist, fail-closed), approvals bound to HMAC action hash + expiry, orchestrator task plans with tool registry, cancellation, durable job queue with idempotency/backoff, EN/ES. Live external provider calls require keys and staging validation. |
| 4 Files | Implemented (demo store) | Signature validation, quarantine, private storage, PDF/DOCX/TXT/MD/CSV/JSON/ZIP parsers, chunking, keyword retrieval with page/section citations, quotas (10 MB file / 500 MB user), deletion propagation, owner-only access. No malware scanner (documented gap). |
| 5 Desktop agent | Implemented (protocol + Node agent; no Electron shell) | Device registration, short-lived rotated credentials, HMAC-signed expiring commands, outbound pull (no inbound port), root allowlist + path canonicalisation/symlink checks, app allowlist, no arbitrary shell, pause/revoke/kill switch, command audit. Windows packager/signing is documented, not built in this Linux sandbox. |
| 6 Voice | Implemented (voice UI + assets API; provider adapters) | On-device browser STT/TTS with visible recording + stop, EN/ES detection, transcript summary gated by privacy gateway, owner-only voice asset upload with explicit consent record, private storage and deletion, OpenAI speech adapters gated by `SPEECH_ALLOWED_PROVIDERS`. Live WebRTC real-time voice and provider-side voice cloning are not enabled (require owner provider validation). |
| 7 Memory & tasks | Implemented | User-controlled memory (propose/dedupe/approve/edit/expire/delete/export, private by default), scheduled tasks with due dates, priority, recurrence, delegation to project members, reminders scheduler with idempotent delivery, quiet hours (timezone aware), in-app + email outbox notifications, daily briefings. Proactive website monitoring is Phase 8. |
| 8 Integrations | Implemented | Connector SDK (OAuth code flow with signed state, encrypted token bundles, refresh-token rotation, revoke), Google Calendar read + approval-gated event creation, Gmail read + approval-gated send, GitHub read + approval-gated issue/comment, outbound network gateway (SSRF blocks: loopback/private/link-local/metadata, redirect revalidation, per-domain rate limits, response size/time caps, audit), research workspace with robots.txt respect, untrusted-content isolation, prompt-injection detection and citations, project boards. WhatsApp/Instagram personal-account automation and isolated browser automation intentionally not offered. |
| 9 Autonomy | Pending | |
| 10 Hardening | Pending | |
| 11 Operations | Pending | |

## Runtime modes
- **Demo/offline mode (default when Supabase env is absent):** runs the web app with a local JSON data store under `.data/` and a deterministic offline LLM provider so every flow can be demonstrated without cloud credentials. Clearly labelled in the UI.
- **Supabase/cloud mode:** enabled when Supabase env vars and provider keys are configured; SQL migrations and RLS live in `packages/db`.
