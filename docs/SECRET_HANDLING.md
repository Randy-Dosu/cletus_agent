# Secret Handling Guide

1. Only `.env.example` is committed. Real values go in `.env.local` or the host's secret manager (Vercel env vars, Supabase secrets).
2. `SUPABASE_SERVICE_ROLE_KEY`, provider API keys, `CLETUS_APP_SECRET`, `CRON_SECRET`, OAuth client secrets and `GOOGLE_CLIENT_*` are server-only. Never prefix with `NEXT_PUBLIC_` and never import them into client components.
3. Integration tokens (OAuth access/refresh tokens) are stored server-side encrypted (AES-256-GCM via `encryptSecret()` in `packages/core/src/crypto.ts`) and never returned by APIs.
4. `redactSecrets()` runs before anything is logged. Restricted-secret patterns (API keys, PEM keys, JWTs, password assignments, cookies, recovery codes, card numbers) are additionally blocked by the LLM privacy gateway even if the user approves.
5. CI runs a pattern-based secret scan (`.github/workflows/ci.yml`). Do not commit sample secrets in tests — construct fake values programmatically.
6. Rotate any secret that was ever pasted into chat, logs or an issue. Revocation paths: `/app/settings` (sessions), `/app/devices` (local agents), `/app/integrations` (OAuth tokens).
7. Desktop builds and the local agent receive only per-device short-lived credentials; service keys are never bundled.
