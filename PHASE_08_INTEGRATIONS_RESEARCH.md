# Phase 8 — Application Integrations and Web Research

## Goal
Connect Cletus to approved external services and websites.

## Work packages
- Build connector framework with OAuth, narrow scopes, token rotation and revocation.
- Prioritize email/calendar/storage and GitHub/developer workflows.
- Validate Microsoft/Google office integration options.
- Validate WhatsApp Business Platform and Instagram API capabilities and account eligibility; do not promise unsupported personal-account operations.
- Add AI-provider comparison through separate, privacy-gated requests.
- Add browser automation in isolated profiles and approved domains.
- Add website scraping with robots/terms/access review, rate limits, caching and citations.
- Implement SSRF defenses, redirect revalidation and prompt-injection isolation.
- Require exact destination/content confirmation for sends, posts, shares and submissions.

## Deliverables
Connector SDK, first production connectors, integration settings, research workspace, citations and per-connector permissions.

## Acceptance gate
Every connector has documented scopes, revocation, error handling and tests. External writes require approval. No CAPTCHA, paywall or access-control bypass.
