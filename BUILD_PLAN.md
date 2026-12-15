# Build Plan — Phased Delivery

## Rule
**Cletus MUST be built in phases.** Each phase produces a demonstrable build and passes its acceptance gate before the next starts. No feature from a later release is built early.

## Order
| Step | Release | Phases | Audience | Outcome |
|---|---|---|---|---|
| 0 | Preparation | 0 | Owner | Decisions, scope, cost ceiling, providers |
| 1 | **MVP Alpha** | 1, 2, 3, 7A | Owner only | Secure chat through the privacy gateway, tasks and reminders |
| 2 | **MVP Beta** | 4, 8A, 10A | Owner + up to 5 trusted users | Text documents, one calendar, hardening |
| 3 | R2 Desktop | 5 | Limited | Windows app and scoped local agent |
| 4 | R3 Voice | 6 | Limited | Speech, live voice, owner voice |
| 5 | R4 Secretary and connectors | 7B, 8B | Limited | Memory, briefings, more integrations |
| 6 | R5 Autonomy | 9 | Limited | Multi-agent and collaboration |
| 7 | General availability | 10B | All approved users | Full security review and release |

Phase 11 (operations) starts in lightweight form at MVP Beta and continues.

## Gate procedure
1. All phase deliverables exist and tests pass in staging.
2. Evidence is recorded (test report, demo, known limitations).
3. Threat model, risk register and data flows are updated.
4. No unresolved critical or high security finding.
5. Owner records go or no-go in `DECISIONS.md`. A no-go keeps the next phase closed.

## Slice order inside a phase
Schema and authorization, then API, then UI, then tests for denial and failure, then documentation. Each slice sits behind a feature flag that is off by default.

## Estimates
Dates and effort are set in Phase 0 once team size and weekly hours are known. None are assumed here.
