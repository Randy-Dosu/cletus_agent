# ADR-12 — Live Voice Session Grant (Proposed)

Status: Proposed — disabled by default; awaiting owner acceptance.
Date: 2026-12-15

## Decision (proposed)
A live voice session may carry a session-scoped disclosure grant for one provider/model lasting at most the session duration (<= 30 min), visibly displayed with a stop control. Restricted secrets remain blocked. Transcripts stay sensitive and are never logged by the gateway.

## Implementation note
Perchunk/session grants are feature-flagged off; default behaviour asks for per-request approval.
