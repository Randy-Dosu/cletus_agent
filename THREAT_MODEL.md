# Threat Model

Assets: credentials, files, voice samples, conversations, memory, integration tokens, local computer access, project data and audit logs.

Threats and controls:
1. Prompt injection in websites/files/messages: treat as untrusted; isolate data from instructions; policy-gated tools.
2. LLM data leakage: classification, secret detection, approval, minimization and fail-closed gateway.
3. Cross-user exposure: RLS, tenant/project scopes and adversarial access tests.
4. Local agent compromise: standard user, workspace allowlists, short-lived credentials, no arbitrary shell, emergency stop.
5. Malicious uploads: quarantine, signature validation, archive path checks, scanning and no auto-execution.
6. OAuth token theft: server-side encrypted storage, narrow scopes, rotation and revocation.
7. SSRF: block private/loopback/link-local/metadata destinations; revalidate redirects.
8. Unauthorized external action: exact-action approval, destination preview, expiry and audit.
9. Voice misuse: owner-only cloning, consent, protected storage and anti-deception rules.
10. Supply-chain compromise: dependency pinning/scanning and signed builds.
11. Trusted-user abuse: scoped permissions, quotas and audit.
12. Data loss: versioning, backups and restore drills.

Test malicious files/pages, altered approvals, expired tokens, revoked devices, cross-tenant access, secret detection and path traversal.
