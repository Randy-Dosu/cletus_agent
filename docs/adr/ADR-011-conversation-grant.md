# ADR-11 — Conversation-Scoped LLM Disclosure Grant (Proposed)

Status: Proposed — disabled by default; awaiting owner acceptance.
Date: 2026-12-15

## Problem
Per-request approval interrupts normal chat whenever a conversation contains personal facts.

## Decision (proposed)
A user may grant a time-boxed (<= 60 min) disclosure grant scoped to one conversation, one provider and one model. Every new request still runs secret detection (restricted secrets are always blocked) and classifies content. The grant never extends to other providers/conversations/actors, and is revoked by the emergency stop.

## Implementation note
The current build implements strict per-request approval only. The grant is feature-flagged off and not enabled until the owner accepts this ADR.
