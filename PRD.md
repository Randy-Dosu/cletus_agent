# Product Requirements Document

## Vision
A personal assistant that can read, write, reason, plan and execute tasks ordered by its users, while keeping the owner in control of data disclosure and consequential actions.

## Users
**Owner:** primary administrator; controls security policy, integrations, trusted users, retention, budgets and system settings.
**Trusted user:** separate account with explicitly granted permissions, project access and delegated tasks.
**Agent identity:** scoped non-human identity with expiry, revocation and audit attribution.

## Functional requirements
1. Natural-language text and voice conversations in English and Spanish.
2. Multi-step planning with dependencies, checkpoints, progress and cancellation.
3. Reasoning support: compare choices, identify assumptions, challenge weak arguments and state uncertainty.
4. File upload and instruction-led processing across documents, spreadsheets, slides, images, audio, video, archives and source code.
5. Generate/edit documents, spreadsheets, presentations, reports, code and structured data.
6. User-controlled personal/project document library with search, versioning, access control and deletion.
7. Windows operations through a local agent: scoped file access, approved apps, browser workflows and constrained developer tools.
8. Research and scraping of user-specified, authorized websites with citations and retrieval dates.
9. Integrations with email, calendar, storage, office, messaging, social, GitHub, VS Code, browsers and other AI assistants where supported.
10. Speech-to-text, text-to-speech, real-time voice, audio transcription and summarization, plus owner-only voice cloning.
11. Persistent, searchable memory for preferences, conversations, projects, people, commitments and decisions.
12. Tasks, priorities, deadlines, recurring reminders, project tracking, delegation, daily briefings and approved monitoring.
13. Separate trusted-user accounts, scoped collaboration and audit.
14. Approval inbox, activity history, notifications, usage budgets and emergency stop.

## Non-goals for MVP
Unrestricted OS control; silent external sending/publishing/submission; payments or legal acceptance; credential-store access; bypassing CAPTCHAs/paywalls/access controls; local LLMs; cloning another person's voice.

## Acceptance criteria
- Owner can invite a trusted user and assign granular permissions.
- Users can chat, upload supported files and request document operations.
- A task plan shows steps, risks, required permissions and approvals.
- Sensitive external LLM content pauses for approval; restricted secrets are blocked.
- Local agent operates only within authorized workspaces.
- External writes show exact destination and content and require confirmation.
- Memory and library items can be inspected, corrected and deleted.
- Tool actions are auditable and Cletus reports verified success, failure or partial completion.

## Quality attributes
Tenant isolation, secure defaults, reliability, accessibility, recoverable tasks, typed tool contracts, provider abstraction, cost controls and transparent execution.
