# Database (Supabase / Postgres)

Migrations in `migrations/` are append-only and mirror the schema used by the cloud store.

## Design
- Every logical table from `DATABASE_SCHEMA.md` exists with uniform columns:
  `id text primary key`, `workspace_id text`, `owner_id text`, `data jsonb` (full domain record),
  `created_at`, `updated_at`. A few tables add explicit columns used by RLS (`workspace_members.status`,
  `workspaces.owner_id`, `workspaces.name`, `workspaces.settings`).
- This keeps the TypeScript `Store` interface (`packages/core/src/store.ts`) generic while RLS is
  enforced against explicit columns (`workspace_id`, `owner_id`).
- RLS is enabled and **forced** on every table. Policies:
  - Personal tables (`sessions`, `conversations`, `messages`, `approvals`, `files`, `file_chunks`,
    `memory_items`, `integrations`, `devices`, `voice_assets`, `users`): owner-only (`owner_id = auth.uid()`).
  - Workspace tables (`projects`, `project_members`, `tasks`, `task_steps`, `notifications`): active
    workspace members may read; owner/row-owner writes.
  - Workspaces/members/invitations: owner manages.
  - `audit_events`: owner read-only, updates/deletes revoked for `authenticated`/`anon`.
- Private storage buckets: `uploads`, `artifacts`, `project-knowledge`, `audio`, `voice-assets`.
  Object keys are `{bucket}/{workspaceId}/{userId}/{file}`; policies scope by the `userId` segment;
  `voice-assets` is owner-only.
- Service-role key is used only in server route handlers (`apps/web/lib/store/supabase-store.ts`)
  and never shipped to the client bundle.

## Apply
```
supabase db push                     # hosted project
# or
psql "$DATABASE_URL" -f migrations/0001_init.sql -f migrations/0002_storage_policies.sql
```

## Cloud-mode store caveat
`SupabaseStore` is implemented against the service-role PostgREST API. It must be smoke-tested
against your staging project before production (see `docs/IMPLEMENTATION_STATUS.md`).
