# ADR-10 — Default Retention Values (Proposed)

Status: Proposed — awaiting owner acceptance (see REVIEW_CHANGES.md).
Date: 2026-12-15

## Decision (proposed)
Default retention values: conversations 12 months unless user changes/deletes; uploaded files until user deletes (30-day soft trash); audit events 12 months; usage metadata 24 months; voice assets until owner deletes; accounts deleted with 30-day grace.

## Consequences
Retention jobs run daily (`/api/cron/tick`); users can override shorter retention in settings. Changes require a new ADR per Phase 11 change control.
