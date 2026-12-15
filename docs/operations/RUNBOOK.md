# Operations runbook (Phase 11 preview & Phase 10 operations)

## Environments
- **Demo/offline** (default): `CLETUS_MODE=demo`, data in `.data/store.json`, offline deterministic LLM provider, browser speech only.
- **Cloud**: Supabase env (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`), `CLETUS_MODE=cloud`, `CLETUS_APP_SECRET` (≥32 chars), provider keys + `LLM_ALLOWED_PROVIDERS`.

## Health & monitoring
- `GET /api/health` → `{ ok, version, mode, demo, hasSupabase, time }`.
- `GET /status` page → mode, data store, LLM provider, app secret presence.
- `GET /api/admin/backup` (owner) → provider health + cost/latency summary from the usage ledger.
- Structured logs: `log(level, event, fields)` in `@cletus/core` (never logs secrets or prompt content).
- Recommended alerts: approval backlog > 10, budget ≥ 70% (warn) / 100% (hard stop logged as `BUDGET_EXHAUSTED`), `api.unhandled_error` rate, cron tick failures, integration refresh failures (`lastError` on integration record).

## Scheduled work
- `POST /api/cron/tick` with `Authorization: Bearer $CRON_SECRET` (or `x-cron-secret`) → processes due jobs: `task.run`, `reminders.tick` (reminders, quiet-hour deferral, memory/approval expiry), `briefing.generate`.
- In demo mode the endpoint is open; in cloud mode a missing `CRON_SECRET` returns 403.
- Suggested schedule: every 5 minutes for jobs; reminders are idempotent so retries are safe.

## Incident response
1. **Suspected data leak / provider issue** → Owner: Settings → Activate **Emergency stop** (halts all LLM disclosure + automations). Check Activity (`/app/activity`) and `audit_events` for `llm.request_*`, `external_action.*`.
2. **Compromised trusted user** → Members → Suspend (revokes sessions and blocks API access). Review their project memberships and task assignments.
3. **Compromised device** → Devices → Revoke (cancels pending commands; agent stops on next heartbeat 401).
4. **Compromised connector token** → Integrations → Revoke (clears encrypted bundle, best-effort upstream revoke).
5. **Rollback code** → redeploy previous commit; database migrations are additive (`0001`–`0003`) and safe to leave in place.
6. **Restore data** → Settings → Download backup (verify checksum via `/api/admin/backup`), restore with `POST /api/admin/backup { action: "restore", bundle, confirm: "RESTORE" }` (owner only).

## Backup & restore exercise (tested in `hardening.test.ts`)
- Export: `createBackup(store, [workspaceId])` produces `cletus-backup-v1` with per-collection counts + SHA-256 checksum.
- Verify: `verifyBackup(bundle)` checks format, collection completeness and `restoreBackup` recomputes the checksum (tamper → 400).
- Restore into empty store, or into an existing workspace with `workspaceIds` (upsert by id).

## Retention
- Workspace settings `retentionDays` (defaults: conversations/files/memory 365, audit 365, usage 730).
- `POST /api/admin/retention { execute: false }` → dry-run plan; `{ execute: true }` → soft-deletes conversations/files/memory/notifications, removes old jobs and llm_calls; audit events are only deleted when audit retention is explicitly configured.
- **Audit events are never deleted by default.**

## Support process
- Owner manages members (≤ 5 trusted users), permissions, integrations, devices and settings.
- Trusted users can use chat, tasks, files, memory, voice (use only), projects they belong to, research, calendar read (if granted), connectors read (if granted).
- All user-visible errors use stable codes (`error.code`) with a `correlationId` that matches audit entries.
