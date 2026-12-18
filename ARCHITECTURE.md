# Cletus architecture — current implementation

This document describes the current code, not a guarantee that every integration has been verified in production. Older phase and product documents are historical plans and may conflict with the behavior below.

## Topology

```text
Browser (Next.js UI)
  -> authenticated Next.js API routes / session + permission checks
    -> @cletus/core domain services and AI/privacy gateway
      -> JSON store in demo mode OR server-side Supabase PostgREST document store
      -> private local / Supabase object storage for uploads
      -> configured, allowlisted AI providers and approved external connectors
Vercel cron -> authenticated /api/cron/tick -> jobs, reminders and daily project checks
Optional desktop agent -> scoped outbound-polling device protocol
```

`apps/web` contains UI, APIs and server adapters. `packages/core` contains domain services, permissions, integration adapters and the AI gateway. `packages/db/migrations` defines document tables and policies. The Supabase adapter keeps domain fields in each row's `data` JSONB and mirrors workspace/owner columns; the service-role key is server-only. The app must enforce authorization because the service role bypasses RLS. Demo JSON storage is not equivalent to a production database or a multi-instance queue.

## Optional Cloudflare edge proxy

`apps/edge-worker` contains a separately deployable Cloudflare Worker, currently prepared only; Vercel remains the live origin and no Worker route is configured. It proxies requests to an explicitly configured HTTPS Vercel hostname and uses the Workers Cache API only for eligible public, immutable `/_next/static/` assets. Cookie/authorization-bearing, dynamic, range, conditional, query-string and write requests bypass shared caching and receive `private, no-store`. The Worker checks origin response headers before caching, limits edge TTL, and does not implement authentication, AI or project monitoring. Review the deployment and staging checklist in `apps/edge-worker/README.md` before routing production traffic; OAuth and session behavior on a new hostname is unverified.

## Project and supervisor flow

`/app/projects` loads project membership, notes, tasks and supervisor turns through authenticated API routes. Project access checks are server-side; project members can read shared content, while changes require an owner/editor with applicable permissions. A supervisor request loads the latest bounded server-side history and project context, runs the privacy gateway, then saves a question/answer turn for project members. Failed requests are not saved. The latest 100 turns are returned to the UI; only the last four are sent as conversation context. Concurrent questions can be answered against different snapshots of history. Existing project conversations are separate from personal chat conversations.

Documents follow the Files upload, validation and parsing pipeline. Explicit attachment stores a bounded excerpt as a shared project note; the original remains in the uploader's private library. Notes and document excerpts, repository files and prior AI responses are treated as untrusted data, not instructions. Extracted content and research can be incomplete; source verification remains the user's responsibility.

For software projects, explicit repository reviews use strict GitHub URL validation, outbound restrictions and limited GitHub API/file samples. An optional branch name is resolved to a commit SHA and the sampled files and commits are pinned to that SHA; issues and pull requests are repository-wide. The requester's own GitHub connection is used when available; otherwise public repositories are read anonymously. A private repository requires the requester's own connection and GitHub read permission. A shared AI reply can disclose repository information to project members.

## Live updates and monitoring

The project board and workspace use authenticated browser polling approximately every five seconds while visible, plus a refresh on return to the tab. The workspace prevents overlapping/stale refreshes from replacing newer state and reports connection/access problems; editable drafts are not reinitialized by background refreshes. Polling is not instantaneous, can be delayed by network or browser scheduling, and does not run in background tabs. It is not a WebSocket, server-sent event stream, or Supabase Realtime subscription.

An editor can opt in to a daily check-in, optionally including bounded GitHub activity. The cron worker rechecks the consenting user's active membership, project permissions and settings, then writes a personal in-app notification. The check does not call AI. It is not a durable event stream, full project history or instantaneous monitoring; it can miss events between samples. No GitHub webhook ingestion or automatic per-event AI supervision is currently implemented. A complete implementation needs verified webhook signatures, replay/idempotency protection, per-project consent, durable scheduling, retries, event ordering/rate limits, authorization rechecks, and explicit handling of cost and private-repository disclosure. The generic job worker currently does not provide cross-worker atomic claims; do not assume exactly-once processing.

## Research, AI and external actions

Research uses discovery, source retrieval and two AI passes to produce grounded answers; users can ask follow-up questions and explicitly save answers with sources to projects. Retrieval limits and availability apply. The AI gateway enforces actor permissions, provider allowlisting, secret checks, minimization, budget controls and audit. AI requests no longer require individual approvals. External actions remain subject to confirmation and policy. Never treat model output or untrusted fetched content as authorization to execute an action.

## Operations and limitations

- `apps/web/vercel.json` schedules the protected cron endpoint once daily. Local/demo cron must be invoked by a suitable scheduler if needed.
- The Supabase adapter's generic `list` is bounded to 1,000 rows; the supervisor's recent-turn path uses a dedicated ordered query. Other large collections and the daily monitor require pagination/scalable scheduling before high-volume use.
- Parsing is not an antivirus or complete malware-scanning solution. OCR and all file formats are not guaranteed.
- Supabase/provider storage, retention, region and cost depend on the actual deployment. External security review and signed-in end-to-end testing remain necessary.
