# Tool Permissions and Approval Matrix

L0 — Read within granted scope: approved files, visible tasks, shared project content.
L1 — Reversible local write: create draft/file or edit a copy inside an approved workspace.
L2 — External read: approved websites, mailbox or connected service under authorized scopes.
L3 — External write/disclosure: send email/message, publish, submit forms, share files or disclose sensitive content to an LLM. Confirm exact content and destination.
L4 — High impact: payments, legal acceptance, account security/recovery changes, destructive bulk deletion, privilege escalation and production-impacting operations. Disabled by default in MVP; requires a separate high-assurance workflow if later enabled.

Always confirm: messages/emails, publishing, form submissions, file sharing/access changes, important deletion/overwrite, software installation, system/registry/security changes, shared/production Git pushes and deployments. Private LLM disclosure follows `approve_sensitive`; restricted secrets are never disclosed.

Permissions are per user/device/integration/agent, resource and action. Trusted users cannot grant themselves scopes or change owner-wide policy.
