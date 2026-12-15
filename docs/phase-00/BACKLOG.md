# Phase 0 — Prioritised Backlog Baseline

Order follows `BUILD_PLAN.md` release slices. Every item sits behind a feature flag that defaults to off for high-impact behaviour.

## MVP Alpha (phases 1, 2, 3, 7A) — owner only
1. Engineering foundation, CI, env templates, health endpoint, structured logging.
2. Supabase schema, RLS, private buckets, audit events.
3. Demo/offline adapter so the product runs without cloud credentials in development.
4. Owner sign-in, trusted-user invitation foundation, workspace roles.
5. Conversation persistence, chat UI EN/ES.
6. Classification + secret detection + `approve_sensitive` policy engine.
7. Single LLM privacy gateway, provider allowlist, budgets, quota.
8. Approval inbox bound to exact action hash, actor and expiry.
9. Orchestrator plans, task steps, checkpoints, cancellation, outcome reports.
10. Durable job queue with idempotency and retries.
11. Tasks, due dates, reminders, quiet hours, in-app + email notification outbox.

## MVP Beta (phases 4, 8A, 10A) — owner + up to 5 trusted users
12. Secure upload pipeline (signature validation, quarantine, size quotas).
13. Parsers: PDF, DOCX, TXT, Markdown, CSV, JSON.
14. Library with citations to pages/sections, deletion propagation.
15. Google Calendar read + approved create/edit.
16. Security hardening, accessibility, privacy notice, UAT.

## Later releases
- R2 Desktop (phase 5): Windows shell + local agent, scoped file/app operations, revocation, kill switch.
- R3 Voice (phase 6): STT/TTS, live voice, owner-only voice cloning consent workflow.
- R4 Secretary & connectors (phases 7B, 8B): memory, briefings, Gmail/Drive/GitHub connectors, research workspace.
- R5 Autonomy (phase 9): multi-agent workflows, delegated tasks, policy simulation, developer workflows.
- GA (phase 10B) and operations (phase 11).
