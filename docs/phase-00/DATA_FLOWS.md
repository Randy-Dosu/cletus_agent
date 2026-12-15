# Phase 0 — Data Flows

## DF-1 Text request (automatic path)
Client -> API/BFF (authenticate, validate) -> orchestrator -> classifier + secret detector -> policy engine -> LLM gateway -> approved provider (only if public/non-sensitive) -> response -> audit metadata -> client.

## DF-2 Sensitive request (approval path)
Client -> API/BFF -> orchestrator -> classifier marks sensitive -> approval record created (provider, model, purpose, categories, preview, minimised excerpt, action hash, expiry) -> client shows approval inbox -> owner approves exact hash -> LLM gateway re-verifies hash/actor/expiry -> provider call -> audit metadata.

Restricted secrets (passwords, keys, tokens, cookies, private keys, recovery codes) stop at the gateway and are never sent, even with an approval.

## DF-3 File upload and question
Client -> upload-intent -> API validates session/quota -> signature + size validation -> private quarantine -> parse/extract -> classify (unknown = sensitive) -> private storage -> user instruction -> retrieval chunks -> privacy gateway if external processing needed -> response with page/section citations -> audit.

## DF-4 Local agent operation
Agent outbound TLS -> register device (short-lived credential) -> orchestrator requests typed command (e.g. file.write inside approved root) -> policy check -> approval if required -> command signed with expiry -> agent verifies signature/expiry/revocation -> executes inside allowlisted root -> result returned -> verified -> audit.

## DF-5 Voice
Microphone (visible recording indicator) -> STT via approved provider or on-device fallback -> transcript treated as sensitive -> privacy gateway -> response -> TTS. Owner voice sample: explicit ownership confirmation + consent record -> private owner-only bucket -> provider approval -> derived asset stored with deletion path.

## DF-6 Outbound research/scraping
Tool request -> URL validated against SSRF rules (private/loopback/link-local/metadata blocked, redirects revalidated) -> robots/terms check -> rate-limited fetch -> content isolated as untrusted data -> extraction with citations + retrieval date -> never treated as instructions.

## Trust boundaries
Browser, API/BFF, Supabase (cloud), external LLM/speech providers, local Windows device, external websites. Every boundary crossing is authenticated and logged as metadata; sensitive payload logging is prohibited.
