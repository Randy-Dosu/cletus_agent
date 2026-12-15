# Cletus — Personal AI Assistant
Version 1.0.0 | Product discovery baseline

Cletus is a multi-user, voice-enabled personal assistant combining an executive secretary, reasoning partner and permission-governed autonomous operator. It accepts text, voice and uploads; plans work; researches; creates and edits artifacts; operates approved applications; and reports verifiable outcomes.

## Confirmed decisions
- Windows desktop application and web application first; mobile later.
- Supabase cloud backend plus a local Windows computer agent.
- External LLMs only initially; no local model runtime.
- External LLM policy: `approve_sensitive`.
- Free/open-source technologies preferred.
- Owner-only voice cloning, using a sample supplied by the owner.
- English and Spanish initially.
- Owner plus trusted individuals using separate accounts, customizable permissions, shared projects and delegated tasks.
- Proactive multi-step execution within permissions; challenge the owner's reasoning where appropriate.
- Broad file uploads and a user-controlled document library.

## Core principles
Owner authority; least privilege; private by default; approval before consequential actions; transparent plans and audit; honest outcome reporting; user control over memory, files, integrations and devices.

## Production delivery
See `PRODUCTION_MASTER_PLAN.md` and `PHASE_00_DISCOVERY.md` through `PHASE_11_OPERATIONS.md` for the complete start-to-production lifecycle. `RELEASE_CHECKLIST.md`, `RISK_REGISTER.md` and `USER_ACCEPTANCE_TESTS.md` define release controls and verification.

## Specification files
PRD.md, ARCHITECTURE.md, AGENTS.md, SECURITY.md, LLM_PRIVACY_POLICY.md, DATA_GOVERNANCE.md, DATABASE_SCHEMA.md, TOOL_PERMISSIONS.md, DESKTOP_AGENT.md, VOICE_AND_AUDIO.md, FILE_HANDLING.md, APPLICATION_INTEGRATIONS.md, MEMORY_AND_TASKS.md, THREAT_MODEL.md, API_CONTRACT.md, TESTING.md, DEPLOYMENT.md, ROADMAP.md, DECISIONS.md, OPEN_QUESTIONS.md, CONTRIBUTING.md.

This is a specification, not a claim that integrations are already implemented. Validate provider APIs, account eligibility, terms, regional availability and costs before building each connector.
