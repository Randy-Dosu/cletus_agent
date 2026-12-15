# Testing Strategy

Test layers: unit (classification, policy, approvals, permissions, task state), integration (RLS, storage, providers, queues, local-agent protocol), end-to-end (chat/upload/plan/approval/execute/verify/report), security (prompt injection, SSRF, secrets, tenant isolation, token handling, path traversal), reliability (retries, duplicates, disconnect, cancellation, partial completion) and accessibility (keyboard, captions, transcripts, language switch).

Mandatory negative tests: sensitive data not sent before approval; restricted secrets blocked even after approval attempt; changed action invalidates approval; expired approval rejected; trusted user cannot read owner's private memory; revoked device cannot execute; local agent cannot escape approved roots; uploaded prompt injection cannot override policy; external write blocked without confirmation; failed verification is never reported as success.

Release gate: no unresolved critical/high security issues, missing RLS tests, untested restore/revocation or LLM path bypassing privacy gateway.
