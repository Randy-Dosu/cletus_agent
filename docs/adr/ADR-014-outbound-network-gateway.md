# ADR-14 — Outbound Network Gateway (Proposed)

Status: Proposed — implemented in Phase 8 as a mandatory chokepoint.
Date: 2026-12-15

## Decision (proposed)
All outbound network access for research, scraping, connectors and LLM/speech providers goes through a single server-side outbound gateway that enforces: domain allowlist, SSRF blocks (private/loopback/link-local/metadata), redirect revalidation, per-domain rate limits, response size/time limits, and untrusted-content wrapping. Agents and the local desktop agent cannot fetch arbitrary external URLs directly.

## Consequences
Search snippets and URLs cannot exfiltrate data through query strings; every fetch is audited as metadata.
