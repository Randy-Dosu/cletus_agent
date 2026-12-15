# Architecture

## Selected topology
Windows desktop + web clients -> authenticated backend/API -> orchestrator and policy engine -> LLM gateway and tool gateway -> Supabase and approved integrations. A local Windows agent connects outbound to the backend to execute scoped PC tasks. Mobile is a later phase.

## Components
- Desktop UI: chat, voice, uploads, task board, approval inbox, settings and activity.
- Web UI: core workflows using the same authorization model.
- API/BFF: authentication, validation and server-side authorization.
- Supabase: Auth, Postgres, private Storage, optional Realtime.
- Orchestrator: task decomposition, agent dispatch, checkpoints and cancellation.
- Policy engine: user/tenant permissions, data classification, risk and approval.
- LLM gateway: provider allowlist, context minimization, secret detection, approval, quotas and audit.
- Tool gateway: typed tools and connector adapters; agents cannot call tools directly.
- Memory service: scoped retrieval, curation and user controls.
- File pipeline: quarantine, validation, scanning, parsing, OCR, transcription and indexing.
- Queue/workers: durable background jobs, retries and idempotency.
- Windows agent: scoped filesystem/app/browser/developer operations.
- Audit/observability: security events and metrics without raw secret payloads.

## Local agent
Agent initiates outbound TLS connection; no public inbound remote-control port. Register each device, use short-lived revocable credentials, integrity-protected commands, expiry and unique IDs. Run as standard user, not administrator. Local operations stop if agent disconnects.

## Execution flow
Request -> plan -> classify data -> authorize actor -> check tool scope -> assess risk -> approval if required -> execute -> verify result -> audit -> report.

## LLM flow
Classify all context; minimize; block secrets; allow public/non-sensitive data to approved providers; pause for explicit approval for sensitive data; fail closed if classification/policy service is unavailable. Log metadata, not sensitive prompt content.

## Cloud caveat
Supabase is cloud infrastructure. This architecture does not mean data remains solely on the PC. Review provider region, subprocessors, retention, backups and contractual terms.
