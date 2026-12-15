# ADR-13 — Edited-Code Execution Level LX (Proposed)

Status: Proposed — R5 only, disabled by default.
Date: 2026-12-15

## Decision (proposed)
Running tests or code that was edited/generated during a task is classified LX (execution of untrusted code). LX requires an isolated sandbox with no network, no secrets and ephemeral storage, plus explicit approval, and is available only in R5 developer workflows inside an approved project folder. Arbitrary shell remains unavailable in the MVP.

## Implementation note
Developer workflow templates exist in Phase 9 but execution stays dry-run unless a sandbox provider is configured and the owner accepts this ADR.
