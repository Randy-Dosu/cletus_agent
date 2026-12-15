# Security Specification

## Identity and authorization
Use Supabase Auth or equivalent. Require strong authentication and MFA/passkeys where supported. Enforce authorization server-side on every request. Separate owner, trusted user, project member and service identities. Deny by default; revoke sessions, devices and grants promptly.

## Database and storage
Enable RLS on every exposed table; scope by workspace, user and project. Use private storage buckets and short-lived signed URLs. Keep service-role keys server-side. Test owner, member, non-member and revoked-user access.

## Local agent
Run as standard user. Restrict filesystem to approved roots and applications to allowlists. Disable arbitrary shell in MVP. Never read password managers, browser credential stores, cookies, private keys or OS credential databases. Require approval for installation, destructive actions, system settings, privilege elevation and deployments. Provide pause, stop and device revocation.

## Network and secrets
TLS; rate limits; timeouts; request validation; SSRF protections; redirect revalidation; webhook signature/replay protection. Store secrets in server-side secret management, rotate them and redact from logs/prompts/crash reports. Do not ship service keys in desktop builds.

## Approvals
Show exact action, account, recipient/destination, content, attachments, data categories and consequences. Bind approval to exact arguments/action hash and expiry. Any change requires fresh approval. Silence is not consent.

## Audit and incident response
Record actor, device, action, target, time, policy decision, approval and outcome. Do not log secrets or unnecessary sensitive payloads. Support token/device revocation, containment, evidence preservation, notification and recovery.
