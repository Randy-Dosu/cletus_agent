# Routine operations & continuous improvement (Phase 11)

## Cadence

| Frequency | Task | Where / how |
|---|---|---|
| Continuous | Uptime + health checks | `GET /api/health`, `GET /status` (monitor from the hosting provider) |
| Every 5 min | Worker tick | `POST /api/cron/tick` (scheduler with `CRON_SECRET`); also runs `reminders.tick` + `briefing.generate` jobs |
| Daily | Review operations snapshot & alerts | Owner → Settings → **Operations** (`GET /api/admin/ops`) |
| Daily | Review approval inbox backlog | `/app/approvals`; alert when > 10 pending |
| Weekly | Review anomalous / blocked actions | Settings → Operations → "Anomalous / blocked actions (last 7 days)" (`listAnomalousActions`) |
| Weekly | Dependency scan | `npm audit --omit=dev`; pin updates in PRs with test evidence |
| Weekly | Backup export + restore drill | Settings → Owner controls → Download backup; restore into staging via `POST /api/admin/backup {action:"restore", bundle, confirm:"RESTORE"}` |
| Monthly | Retention scan (dry-run then execute) | Settings → Owner controls → Retention dry-run / Execute retention |
| Monthly | Review members, permissions, devices, integrations | `/app/members`, `/app/devices`, `/app/integrations` |
| Monthly | Review provider terms, scopes, costs, connector API changes | Provider dashboards + `GET /api/admin/backup` cost summary |
| Quarterly | Incident drill | Exercise emergency stop, device revoke, integration revoke, restore (see `RUNBOOK.md`) |
| Per release | Release notes + deprecation notices | `docs/operations/RELEASE_NOTES.md`; desktop agent update channel when signed installer is built |

## Monitoring surfaces (no raw sensitive content logged)
- **Operations snapshot** (`buildOperationsSnapshot`): queue depth/failure rate, provider calls/denials/secret blocks/errors/avg latency, spend vs ceiling (ok/warn/exhausted), task completion, approval backlog, device freshness (stale after 30 min), integration errors, active alerts.
- **Audit trail** (`/app/activity`, `audit_events`): every approval, block, external action, device command, integration change and ownable change-control record.
- **Structured logs**: `log(level, event, fields)` with correlation IDs; never logs prompts, tokens, passwords or PII.

## Anomaly review checklist
1. Any `llm.request_blocked_secret` — confirm expected; if frequent, check for a compromised client or a document containing keys.
2. Any `ssrf_blocked`, `outbound.fetch_blocked` — check the requested URL/domain; confirm research allowlist.
3. Any `agent.delegation_refused` / `tool_denied` — confirm the agent scopes are still minimal.
4. Any `external_action.failed` — check connector token errors and reconnect.
5. Any `dev.action_proposed` of kind push/deploy/install — confirm each was approved by the owner with the expected repo/branch.

## Change control
Changes to **classification, external LLM policy, retention, provider allowlists, the approval matrix, local agent privileges or tenant boundaries** require security review plus an ADR (`docs/adr/`) and a change-control record (Settings → Operations → Change control; API `POST /api/admin/ops`). `recordChange()` rejects high-risk change types without an ADR reference.

## Success metrics
Definitions are exposed in the API (`SUCCESS_METRICS`) and in the Operations panel: task success verified, approval clarity, privacy policy enforcement, crash/error rate, recovery time, cost per active user, unauthorized actions blocked. Values are computed from existing collections — no extra telemetry leaves the deployment.

## Support process
- Users report issues with the correlation ID shown in the error banner; search `audit_events` / logs by correlation ID.
- Owner triages: reprioritise in the task board, record a change-control entry if policy is affected, publish to release notes.
- Escalation: Owner → technical lead → security reviewer for anything touching privacy gateway, credentials or tenant boundaries.
