# Database migrations (Supabase / Postgres)

Run in order in the Supabase SQL editor (or `supabase db push`):

1. `0001_init.sql` — all document-store tables (id/workspace_id/owner_id/data/created_at/updated_at), indexes, RLS enabled+forced on every exposed table, helper functions `is_workspace_member` / `is_workspace_owner`, policies, private storage buckets (`uploads`, `artifacts`, `project-knowledge`, `audio`, `voice-assets`).
2. `0002_storage_policies.sql` — storage object policies (per-user path prefix; voice-assets owner-only).
3. `0003_agents_workflows.sql` — Phase 9 tables: `agents`, `agent_runs`, `workflow_templates`, `workflow_runs`, `dev_actions`, `decision_reports` with RLS.
4. `0004_operations.sql` — Phase 11 table: `change_records` with RLS.

All migrations are idempotent (`if not exists`, `drop policy if exists`). The app's Supabase store uses the service-role key server-side and mirrors `workspace_id`/`owner_id` columns for RLS; domain records are stored in `data` jsonb.

Applied to the Cletus Supabase project (`abziopqkkroyavwdqcva`, eu-west-1) as migrations `cletus_0001_init` … `cletus_0004_operations`; verified after apply: 31 tables with RLS enabled and forced, 47 policies (public + storage), 5 private buckets.

5. `0005_cletus_prep.sql` — private study activity, quizzes and attempts; direct client access is revoked.
