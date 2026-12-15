# Phase 0 — User Stories

Status: baseline for implementation. Priority order matches `MVP_SCOPE.md`.

## Owner
- US-01 As the owner I can sign in with a strong credential and enable MFA so only I can administer the workspace.
- US-02 As the owner I can chat with Cletus, see conversation history, export it and delete it.
- US-03 As the owner I can see when a request would send sensitive content to an external model and approve or reject that exact request.
- US-04 As the owner I can ask for a multi-step task, see the plan, pause/cancel it and receive an honest outcome report.
- US-05 As the owner I can keep track of tasks, due dates and reminders with quiet hours.
- US-06 As the owner I can invite up to five trusted users who see nothing private by default.
- US-07 As the owner I can upload PDF, DOCX, TXT, Markdown and CSV files, summarise them and ask questions with page/section citations.
- US-08 As the owner I can connect Google Calendar, read events, and create or edit events only after exact approval.
- US-09 As the owner I can review, correct, export and delete stored memory.
- US-10 As the owner I can register a Windows device, pause it, revoke it and see its activity.
- US-11 As the owner I can use voice input and speech output in English and Spanish, and manage owner-only voice assets with explicit consent.
- US-12 As the owner I can pause all automations with an emergency stop.

## Trusted user
- US-20 As a trusted user I have my own account and only see projects/tasks explicitly shared with me.
- US-21 As a trusted user I cannot access the owner's private conversations, memory, files or voice assets.
- US-22 As a trusted user I can complete tasks delegated to me and request approval for external writes.

## Security / operations
- US-30 As the security owner I can see an audit trail of logins, approvals, tool actions and administrative changes without secrets in logs.
- US-31 As the operator I can revoke access promptly and confirm that revoked devices and sessions stop working.
- US-32 As the operator I can restore from backup and verify data integrity.

## Acceptance linkage
Each story maps to a phase gate in `PRODUCTION_MASTER_PLAN.md` and a test in `TESTING.md` or `USER_ACCEPTANCE_TESTS.md`.
