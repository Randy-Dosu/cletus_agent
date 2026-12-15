# Initial Risk Register

| Risk | Impact | Mitigation | Owner |
|---|---|---|---|
| Sensitive data sent to external model | Severe privacy breach | Central gateway, classification, approval, secret blocking | Security |
| Supabase misconfiguration | Cross-user data exposure | RLS tests, private buckets, server-only service key | Backend |
| Local agent compromise | PC/file compromise | Standard user, allowlists, no arbitrary shell, revocation | Desktop |
| Prompt injection | Unauthorized tool use | Treat retrieved content as untrusted; policy enforcement | AI |
| Provider changes or outage | Feature interruption | Provider abstraction, fallback rules, clear degraded mode | Integrations |
| Uncontrolled usage costs | Financial impact | Quotas, budgets, alerts, per-provider limits | Product/ops |
| Voice clone misuse | Impersonation/reputation harm | Owner-only consent, protected assets, deletion | Security |
| Connector API restrictions | Feature unavailable | Capability validation, documented alternatives | Integrations |
| Malicious uploads | Code execution/data theft | Quarantine, scanning, parser isolation, no auto-run | Files |
| Trusted-user overreach | Unauthorized disclosure/action | Granular scopes, audit, expiry and revocation | Product/security |
| Cloud provider outage/data loss | Availability or data loss | Backups, restore drills, export path | Operations |
