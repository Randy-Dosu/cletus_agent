# Production Release Checklist

## Product
- [ ] Scope and acceptance criteria signed off.
- [ ] English and Spanish reviewed.
- [ ] Upload types/limits and unsupported formats communicated.
- [ ] User onboarding, help and limitations documented.

## Security and privacy
- [ ] RLS enabled and tested on all exposed tables.
- [ ] Private storage and signed URL expiry tested.
- [ ] Secrets absent from client bundle, repository, prompts and logs.
- [ ] `approve_sensitive` gateway covers every external LLM call.
- [ ] Restricted secrets blocked.
- [ ] Exact-action approval and expiry verified.
- [ ] Device revoke, pause and kill switch tested.
- [ ] Trusted-user and cross-tenant tests pass.
- [ ] Prompt injection, SSRF and malicious upload tests pass.
- [ ] Voice sample consent and deletion tested.

## Reliability and operations
- [ ] Backup restore completed.
- [ ] Queue retry/idempotency/cancellation tested.
- [ ] Monitoring and alerts active.
- [ ] Provider budgets and spend alerts configured.
- [ ] Incident response and rollback rehearsed.
- [ ] Dependencies scanned; critical issues resolved.
- [ ] Support and update process staffed.

## Approval
- [ ] Technical lead sign-off.
- [ ] Security/privacy sign-off.
- [ ] Product owner go/no-go.
