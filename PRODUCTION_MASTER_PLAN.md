# Cletus Production Master Plan
Version 1.1 | Start-to-completion delivery plan

## Product outcome
A secure, voice-enabled personal assistant for Windows desktop and web that can reason with users, manage work, process uploads, create artifacts, research approved websites, and operate approved applications through a permissioned local agent. Trusted individuals have separate accounts and scoped access. English and Spanish are initial languages.

## Delivery philosophy
Build a secure, useful vertical slice first. Add capabilities only after identity, authorization, audit, privacy and recovery controls are working. Every phase ends with a demonstrable build, test evidence, documentation and a go/no-go review.

## Production phases
| Phase | Name | Main outcome | Exit gate |
|---|---|---|---|
| 0 | Product discovery and feasibility | Decisions, scope, risks, cost and provider validation | Owner approves scope and constraints |
| 1 | Engineering foundation | Repository, CI, environments, threat model, coding standards | Reproducible build and security baseline |
| 2 | Identity, tenancy and data foundation | Auth, workspaces, trusted users, RLS, storage, audit | Cross-tenant tests pass |
| 3 | Core assistant and LLM privacy gateway | Chat, planning, reasoning, provider abstraction, approve_sensitive | No external model bypass; policy tests pass |
| 4 | Files and document intelligence | Secure uploads, parsing, search, generation | Malicious-file and access tests pass |
| 5 | Windows desktop shell and local agent | Device registration and scoped local operations | Agent isolation, revoke and kill switch pass |
| 6 | Voice and multilingual experience | STT, TTS, live voice, English/Spanish, owner voice | Consent, privacy and audio tests pass |
| 7 | Memory, tasks and proactive secretary | Personal memory, projects, reminders, schedules, delegation | User controls and task recovery pass |
| 8 | Application integrations and web research | Approved APIs, browser workflows, scraping | Each connector has scopes and action approvals |
| 9 | Advanced autonomy and collaboration | Multi-agent workflows, trusted-user collaboration | Delegation and escalation tests pass |
| 10 | Production hardening and release | Security review, backup/restore, monitoring, installer | Release checklist signed off |
| 11 | Operations and continuous improvement | Support, updates, incident response, roadmap | Operational ownership and service targets active |

## Definition of done for every phase
- Requirements and scope documented.
- Threat model and data-flow review updated.
- Permissions, classifications and approval points implemented.
- Automated tests cover success, denial, failure, retry, cancellation and recovery.
- Audit events exist without logging secrets or unnecessary private content.
- User-facing limitations and provider costs are documented.
- Demo and acceptance evidence recorded.
- No unresolved critical security issue.

## Release strategy
Private alpha -> trusted-user beta -> limited production -> general availability. Feature flags and staged rollout. Rollback path required for every release. Never enable high-impact operations by default.

## Project governance
Owner is product/security authority. Technical lead owns architecture and release quality. Each connector owner validates provider terms, scopes, availability and maintenance. Any change to privacy policy, retention, data residency or approval levels requires an explicit decision record.
