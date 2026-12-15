# Deployment and Operations

Separate development, staging and production Supabase projects and provider credentials. Initial topology: Windows desktop/local agent, backend API/orchestrator/workers, Supabase Auth/Postgres/private Storage and approved external LLM/speech providers.

Prefer free/open-source tools and free tiers during development. Document service limits, overages, regions, subprocessors, retention, backup and pricing before production. Do not silently incur paid usage. Keep secrets server-side; sign installers where feasible; pin and scan dependencies; provide rollback.

Define backup frequency, retention, recovery point/time objectives and test restores. Monitor failed jobs, provider errors, queue depth, local agent connectivity, unusual tool actions, approvals and budgets without logging raw sensitive content.

## Provisioned environment (reference deployment, 2026-12-15)

| Resource | Value |
|---|---|
| Supabase project | `cletus` — ref `abziopqkkroyavwdqcva`, region `eu-west-1`, free plan, Postgres 17 |
| Database migrations | `packages/db/migrations/0001`–`0004` applied (recorded as `cletus_0001_init` … `cletus_0004_operations`): 31 tables with RLS enabled + forced, 47 policies, 5 private buckets (`uploads`, `artifacts`, `project-knowledge`, `audio`, `voice-assets`) |
| Vercel project | `cletus` — `prj_BUIm1Tv3hVwq8NHNT8vLiabkFsa2` (team Rancle Technologies), framework nextjs (**Next.js 16.5.1**, Turbopack build), root directory `apps/web`, linked to `Randy-Dosu/cletus_agent` |
| Production URL | https://cletus-rancle-technologies.vercel.app |
| Cloud mode | `CLETUS_MODE=cloud`; store = Supabase PostgREST (service-role key, server-side only); object storage = Supabase Storage REST (private buckets) |

### Vercel environment variables (production + preview + development)

| Key | Type | Notes |
|---|---|---|
| `CLETUS_MODE` | plain | `cloud` |
| `CLETUS_APP_SECRET` | encrypted | 64-hex random secret; signs session cookies and approval HMACs. Rotating it invalidates all sessions. |
| `NEXT_PUBLIC_SUPABASE_URL` | plain | `https://abziopqkkroyavwdqcva.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | encrypted | public key (RLS enforced for anon role) |
| `SUPABASE_SERVICE_ROLE_KEY` | encrypted | server-side only; bypasses RLS — never expose to the browser |
| `CRON_SECRET` | encrypted | bearer secret for `POST /api/cron/tick` |
| `DEFAULT_MONTHLY_BUDGET_USD` | plain | `10` |
| `CLETUS_PUBLIC_URL` | plain | `https://cletus-eight.vercel.app` (used for invitation links) |

Additional optional variables from `.env.example` (LLM providers, speech, Google OAuth) can be added in the Vercel dashboard when the owner is ready to enable external providers; with no LLM provider allowlist configured the app stays on the deterministic offline provider and fails closed for external disclosure.

### Local, untracked credentials

The database password and the generated app/cron secrets were stored only in `.env.deploy.local` at the repo root (gitignored via `.env.*.local`). Never commit that file. Rotate `CLETUS_APP_SECRET` / `CRON_SECRET` in Vercel if it is exposed; the Supabase DB password can be reset from the Supabase dashboard.

### Notes and limits

- `main` currently contains only the specification documents; the application code lives on the working branch `arena/bbcfb494-cletus-agent` and was deployed from there. Merge to `main` and reconnect Git auto-deploy (`gitProviderOptions.createDeployments`) to enable push-to-deploy.
- `apps/web/vercel.json` schedules a daily Vercel cron (`0 6 * * *`, the Hobby-plan maximum) on `/api/cron/tick`; Vercel sends `CRON_SECRET` as a bearer token automatically. For more frequent processing, call `GET /api/cron/tick` with `Authorization: Bearer $CRON_SECRET` from an external scheduler.
- Deployment Protection (Vercel Authentication, `all_except_custom_domains`) is on by default on the team, so `*.vercel.app` URLs show a Vercel login until the owner disables it in Project Settings → Deployment Protection or attaches a custom domain.
- Node runtime is `26.x` (Vercel default); `engines.node >= 20` is satisfied.
- Desktop agent (`apps/desktop-agent`) is not deployed to Vercel; it runs locally on the owner's Windows machine and calls the production URL.
- The sandbox used to build this environment has no outbound route to `*.supabase.co`, so live request-level verification must be done against the deployed URL: `GET /api/health` should report `{"mode":"cloud","demo":false,"hasSupabase":true}`.
