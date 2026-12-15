# Environments and Configuration

| Environment | Purpose | Data store | LLM provider | Notes |
|---|---|---|---|---|
| Development (default) | local dev + preview | `.data/` JSON store | offline deterministic provider | No secrets required. Clearly labelled "Demo mode". |
| Staging | pre-production | separate Supabase project | staging provider keys | Separate credentials from production (DEPLOYMENT.md). |
| Production | real users | production Supabase | owner-approved providers | `CLETUS_APP_SECRET` + Supabase keys required; demo mode refused if `CLETUS_MODE=cloud`. |

## Required env vars
See `.env.example`. The app fails closed: in cloud mode, if the privacy gateway, Supabase credentials or encryption secret are missing, LLM calls and protected routes refuse to run rather than degrading silently.

## Mode detection
`resolveMode()` in `apps/web/lib/env.ts`:
- `cloud` when `CLETUS_MODE=cloud` or Supabase credentials are present.
- `demo` otherwise. The UI shows a persistent "Demo mode — local data store, offline model" banner so nobody mistakes the demo for production.

## Build and run
```
npm install
npm run dev      # http://localhost:3000
npm run test     # unit/contract/security tests
npm run typecheck
npm run build
npm run agent    # local desktop agent (Phase 5), polls the backend outbound
```
