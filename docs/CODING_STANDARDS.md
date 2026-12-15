# Coding Standards

- TypeScript strict mode everywhere. Shared domain logic lives in `packages/core` and must stay pure (no direct network/fs) so it is unit-testable.
- All external input (API bodies, query params, uploads, tool args) is validated with zod at the boundary. Client-supplied roles/classifications are never trusted.
- Server-side authorization on every request: `requireSession()` → `requireWorkspaceMember()` → object-level ownership checks.
- Every outbound LLM/speech call goes through `runGateway()` in `packages/core/src/llm/gateway.ts`. Agents and tools cannot call providers directly.
- Tool calls go through the typed registry (`packages/core/src/tools/registry.ts`); each tool declares risk level (L0–L4), required approval and scopes.
- Secrets never enter logs, prompts, error messages or client bundles. Use `redactSecrets()` before logging any text.
- API errors use stable codes (`{ error: { code, message, correlationId } }`).
- Every state-changing action writes an audit event with actor, workspace, action, target, policy decision and outcome (no sensitive payloads).
- Tests cover success, denial, failure, retry, cancellation and recovery. New permissions require denial tests.
- Migrations are append-only files in `packages/db/migrations`.
- Documentation (status table in `docs/IMPLEMENTATION_STATUS.md`) is updated when a phase lands, including limitations.
