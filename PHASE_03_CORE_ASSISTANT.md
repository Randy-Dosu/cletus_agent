# Phase 3 — Core Assistant and LLM Privacy Gateway

## Goal
Deliver a useful conversational assistant with planning, reasoning and enforceable external-model privacy.

## Work packages
- Build desktop/web chat and conversation history.
- Implement orchestrator, task planner, typed tool registry and policy decision point.
- Add provider abstraction and approved-provider allowlist.
- Implement `approve_sensitive`: public/non-sensitive content can be sent automatically; sensitive/private content pauses for exact-request approval; restricted secrets are blocked; unknown content is sensitive.
- Add secret detection, context minimization and redaction.
- Ensure every model call routes through the gateway; agents cannot call providers directly.
- Add tool invocation approvals, task progress, cancellation and result verification.
- Implement transparent uncertainty and evidence-aware responses.
- Add rate limits, usage budgets and provider failure handling.

## Deliverables
Chat, conversation persistence, planner, reasoning partner, provider gateway, approval inbox, task timeline and audit trail.

## Acceptance gate
Automated tests prove no sensitive content leaves before approval, no restricted secret is sent even after an approval attempt, modified requests require new approval, and no direct model call bypass exists.

## Exit criteria
A user can issue a multi-step task, review the plan, approve required disclosures/actions, cancel it and receive a verified outcome report.
