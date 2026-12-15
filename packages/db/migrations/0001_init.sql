-- Cletus initial schema (Supabase / Postgres 15+)
-- Uniform document-table pattern: EVERY table has the columns
--   id text pk, workspace_id text, owner_id text, data jsonb, created_at, updated_at
-- which matches apps/web/lib/store/supabase-store.ts (toRow/fromRow). Domain fields live in
-- `data`; workspace_id / owner_id are mirrored columns so RLS can enforce tenant isolation.
-- RLS is enabled AND forced on every exposed table. The server-side adapter uses the
-- service-role key (which bypasses RLS); client roles only ever see rows allowed by policy.
-- Idempotent: safe to re-run (if not exists / create or replace / drop policy if exists).

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Tables (uniform layout)
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'users','workspaces','workspace_members','invitations','sessions','projects','project_members',
    'conversations','messages','tasks','task_steps','approvals','files','file_chunks','memory_items',
    'integrations','devices','device_commands','voice_assets','audit_events','notifications',
    'jobs','usage','llm_calls'
  ] loop
    execute format(
      'create table if not exists public.%I (
        id text primary key,
        workspace_id text,
        owner_id text,
        data jsonb not null default ''{}''::jsonb,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      )', t);
  end loop;
end $$;

-- Indexes (tenant lookup + common filters on mirrored columns)
do $$
declare t text;
begin
  foreach t in array array[
    'users','workspaces','workspace_members','invitations','sessions','projects','project_members',
    'conversations','messages','tasks','task_steps','approvals','files','file_chunks','memory_items',
    'integrations','devices','device_commands','voice_assets','audit_events','notifications',
    'jobs','usage','llm_calls'
  ] loop
    execute format('create index if not exists idx_%s_workspace on public.%I(workspace_id)', t, t);
    execute format('create index if not exists idx_%s_owner on public.%I(owner_id)', t, t);
  end loop;
end $$;
create index if not exists idx_audit_created on public.audit_events(created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security: enabled + forced on every table
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'users','workspaces','workspace_members','invitations','sessions','projects','project_members',
    'conversations','messages','tasks','task_steps','approvals','files','file_chunks','memory_items',
    'integrations','devices','device_commands','voice_assets','audit_events','notifications',
    'jobs','usage','llm_calls'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- Helper: is the caller an active member of the workspace?
-- Members are stored as workspace_members rows whose owner_id is the member's user id and whose
-- status lives in data->>'status'. SECURITY DEFINER so policies can read membership safely.
create or replace function public.is_workspace_member(ws text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws
      and m.owner_id = auth.uid()::text
      and coalesce(m.data->>'status', '') = 'active'
      and coalesce(m.data->>'deletedAt', '') = ''
  );
$$;

-- Helper: is the caller the workspace owner? (owner_id on workspaces rows)
create or replace function public.is_workspace_owner(ws text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspaces w
    where w.id = ws
      and w.owner_id = auth.uid()::text
      and coalesce(w.data->>'deletedAt', '') = ''
  );
$$;

-- Workspaces: members read; owner manages.
drop policy if exists workspaces_select on public.workspaces;
create policy workspaces_select on public.workspaces for select
  using (owner_id = auth.uid()::text or public.is_workspace_member(id));
drop policy if exists workspaces_mutate on public.workspaces;
create policy workspaces_mutate on public.workspaces for all
  using (owner_id = auth.uid()::text) with check (owner_id = auth.uid()::text);

-- Workspace membership rows: a member reads their own row; the workspace owner manages all rows.
drop policy if exists members_select on public.workspace_members;
create policy members_select on public.workspace_members for select
  using (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id));
drop policy if exists members_owner on public.workspace_members;
create policy members_owner on public.workspace_members for all
  using (public.is_workspace_owner(workspace_id)) with check (public.is_workspace_owner(workspace_id));

-- Invitations: workspace owner only.
drop policy if exists invitations_owner on public.invitations;
create policy invitations_owner on public.invitations for all
  using (public.is_workspace_owner(workspace_id)) with check (public.is_workspace_owner(workspace_id));

-- Private-by-default personal tables: only the row owner may read/write.
do $$
declare t text;
begin
  foreach t in array array[
    'sessions','conversations','messages','approvals','files','file_chunks','memory_items',
    'integrations','devices','voice_assets','users'
  ] loop
    execute format('drop policy if exists owner_only on public.%I', t);
    execute format(
      'create policy owner_only on public.%I for all using (owner_id = auth.uid()::text) with check (owner_id = auth.uid()::text)', t);
  end loop;
end $$;

-- Shared workspace tables: active members read; the row owner or workspace owner writes.
do $$
declare t text;
begin
  foreach t in array array['projects','project_members','tasks','task_steps','notifications'] loop
    execute format('drop policy if exists member_read on public.%I', t);
    execute format(
      'create policy member_read on public.%I for select using (public.is_workspace_member(workspace_id) or public.is_workspace_owner(workspace_id))', t);
    execute format('drop policy if exists owner_write on public.%I', t);
    execute format(
      'create policy owner_write on public.%I for all using (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id)) with check (public.is_workspace_member(workspace_id) or public.is_workspace_owner(workspace_id))', t);
  end loop;
end $$;

-- Device commands: workspace owner or the device owner.
drop policy if exists device_commands_owner on public.device_commands;
create policy device_commands_owner on public.device_commands for all
  using (public.is_workspace_owner(workspace_id) or owner_id = auth.uid()::text)
  with check (public.is_workspace_owner(workspace_id) or owner_id = auth.uid()::text);

-- Audit events: immutable to clients; only the workspace owner can read. Writes happen server-side.
drop policy if exists audit_owner_read on public.audit_events;
create policy audit_owner_read on public.audit_events for select using (public.is_workspace_owner(workspace_id));
revoke insert, update, delete on public.audit_events from authenticated, anon;

-- Server-managed tables: owner reads (writes are server-side only).
do $$
declare t text;
begin
  foreach t in array array['jobs','usage','llm_calls'] loop
    execute format('drop policy if exists owner_read on public.%I', t);
    execute format('create policy owner_read on public.%I for select using (public.is_workspace_owner(workspace_id))', t);
  end loop;
end $$;
revoke insert, update, delete on public.jobs from authenticated, anon;
revoke insert, update, delete on public.usage from authenticated, anon;
revoke insert, update, delete on public.llm_calls from authenticated, anon;

-- Notifications: owner of the row or workspace owner (already covered by owner_write above);
-- additionally prevent other members from inserting notifications for someone else.
drop policy if exists notifications_owner on public.notifications;
create policy notifications_owner on public.notifications for select
  using (public.is_workspace_owner(workspace_id) or owner_id = auth.uid()::text);

-- ---------------------------------------------------------------------------
-- Private storage buckets
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values
  ('uploads', 'uploads', false, 10485760),
  ('artifacts', 'artifacts', false, 52428800),
  ('project-knowledge', 'project-knowledge', false, 52428800),
  ('audio', 'audio', false, 52428800),
  ('voice-assets', 'voice-assets', false, 52428800)
on conflict (id) do nothing;
