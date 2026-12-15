# Production release checklist — status after Phase 10

Legend: [x] verified by code + automated test · [~] implemented, not verifiable in this sandbox (needs live environment) · [ ] open

## Product
- [x] Scope and acceptance criteria signed off against `MVP_SCOPE.md` (M1–M8 implemented; see `IMPLEMENTATION_STATUS.md`).
- [x] English and Spanish supported (language detection, model + UI copy for major flows).
- [x] Upload types/limits communicated (Files page + docs: 10 MB/file, 500 MB/user, PDF/DOCX/TXT/MD/CSV/JSON/ZIP).
- [~] User onboarding/help/limitations documented (Status, Privacy, Security pages + README).

## Security and privacy
- [x] RLS enabled on all exposed tables (`0001_init.sql`, `0002_storage_policies.sql`, `0003_agents_workflows.sql`), **tests of live RLS policies**: [~] needs Supabase project.
- [x] Private storage policies and owner-only voice assets written; signed URL expiry handled by Supabase Storage [~].
- [x] Secrets absent from client bundle, logs and prompts; restricted secrets hard-blocked at the gateway.
- [x] `approve_sensitive` gateway covers every external LLM call (chat, files, audio summaries, research, task steps, workflows).
- [x] Restricted secrets blocked even after approval attempts.
- [x] Exact-action approval + expiry verified (HMAC action hash, 15-min TTL, one-time consumption).
- [x] Device revoke, pause and kill switch tested.
- [x] Trusted-user and cross-tenant tests pass.
- [x] Prompt injection, SSRF and malicious upload tests pass.
- [x] Voice sample consent and deletion tested.
- [x] Emergency stop halts LLM disclosure and automations.

## Reliability and operations
- [x] Backup restore completed and tamper-tested (`hardening.test.ts`).
- [x] Queue retry/idempotency/cancellation tested.
- [~] Monitoring and alerts active (health endpoint, status page, structured logs, cost summary; external alerting to be wired to the host).
- [x] Provider budgets and spend alerts configured (gateway budget ceiling, 70% warn log, 100% hard stop).
- [x] Incident response and rollback rehearsed (runbook above; emergency stop, revoke, restore paths tested).
- [x] Dependencies scanned (`npm audit`: 2 moderate via next→postcss, no fix available at pinned version, documented).
- [~] Support and update process staffed (support process documented; desktop installer signing/update channel pending Windows build environment).

## Approval
- [ ] Technical lead sign-off (owner action).
- [ ] Security/privacy sign-off (owner action after reviewing `SECURITY_REVIEW_PHASE_10.md`).
- [ ] Product owner go/no-go (owner action).
