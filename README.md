# Cletus

Cletus is a web-based learning and project assistant, with a permission-governed backend and an optional desktop-agent prototype. It provides chat, research, project supervision, document tools and **Cletus Prep by Rancle Technologies**. This repository contains working code as well as older planning documents; historical specifications are not evidence that a feature is production-ready.

## Current capabilities

- **Projects:** shared project boards, tasks, notes, research excerpts and a saved supervisor conversation. Project members can read the conversation; project editors with chat permission can contribute. The supervisor uses bounded project context and recent conversation history.
- **Documents:** project editors can upload PDF, DOCX, PPTX, TXT or Markdown. The original is private to the uploader in Files; a bounded extracted excerpt is shared in project notes. Deleting the original does not remove the shared excerpt. AI guidance may use only part of the excerpt.
- **GitHub:** software projects can link a public or private repository and request a bounded, read-only AI review of the default branch or a named branch. The branch is pinned to a commit for each review; issues and pull requests remain repository-wide. Private access requires the requesting user's own GitHub connection with read access. Repository excerpts and answers may be sent to the configured AI provider and shared with project members.
- **Research:** grounded discovery, cited sources, follow-up questions and explicit saving of research answers to a project. Discovery can fail; the application should report failure rather than invent sources.
- **Prep:** shared quizzes and a dashboard, file-assisted study and practice. Quiz publication is explicit; it is not a live timed competition.
- **Controls:** workspace roles and project membership, a privacy gateway, secret detection, provider allowlists and budgets. AI calls use the configured allowed provider without per-request approval; consequential external actions still require confirmation.

## Live updates and known limits

Project pages poll the server approximately every five seconds while visible; they are **not** a push-based real-time subscription. The shared conversation displays the latest 100 exchanges and the supervisor uses at most four previous exchanges. Project edits and conversations are not guaranteed to refresh while the tab is hidden or offline. An opt-in daily check can sample GitHub activity and recorded tasks/notes and send an in-app check-in. It is not a complete history, real-time GitHub monitoring, or automatic AI guidance on each event. Those event-driven capabilities remain unimplemented.

Conversation and project context can include sensitive information. Share only with intended project members; do not include passwords, keys or tokens. On-demand GitHub review can disclose private repository details in a shared answer. Live signed-in workflows, scheduled checks and private repository access should be verified in the target environment before relying on them.

## Repository layout

- `apps/web` — Next.js app, API routes, project/research/Prep UI and server adapters.
- `packages/core` — domain services, permissions, AI gateway, integrations and job logic.
- `packages/db/migrations` — Supabase document tables, RLS, storage and Prep schema.
- `apps/desktop-agent` — scoped desktop-agent prototype, not a packaged production desktop app.
- `apps/edge-worker` — optional Cloudflare reverse proxy with conservative static-asset caching; prepared but not deployed or routed.
- `ARCHITECTURE.md` — current data flows and operational limitations; `docs/IMPLEMENTATION_STATUS.md` includes historical phase information.

## Local development

Requires Node.js 20+ and npm. From the repository root:

```sh
npm ci
npm run dev
```

The default demo mode uses local data and an offline provider. For cloud mode, copy `.env.example` to `.env.local` and configure the server-only Supabase, app-secret and allowed provider settings; see `DEPLOYMENT.md`. Never commit credentials. Keep the Supabase service-role key on the server. Check the sample env file and deployment setup for all required values.

```sh
npm run typecheck
npm test
npm run build
```

## Deployment and security

The web app is deployable to Vercel with Supabase-backed document storage and private object storage. The Vercel cron configuration schedules `/api/cron/tick` daily; protect it with `CRON_SECRET`. Actual deployment configuration, permissions, migration state, service limits and signed-in behavior must be verified in the target environment. Historical plans in `PHASE_*.md` and other design documents may describe superseded approval rules, voice cloning or proposed functionality. See `SECURITY.md`, `DEPLOYMENT.md`, and `ARCHITECTURE.md` alongside the code.
