-- Cletus initial schema (Supabase / Postgres 15+)
-- Uniform document-table pattern: every logical table has common columns and a JSONB
-- payload; RLS is enforced on the explicit workspace_id / owner_id columns.
-- Apply with: supabase db push  (or psql -f packages/db/migrations/0001_init.sql)

create extension if not exists "pgcrypto";

-- Helper: current authenticated user id (Supabase Auth)
-- auth.uid() is provided by Supabase.

create table if not exists public.workspaces (
  id text primary key,
  owner_id text not null,
  name text not null,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text, -- the member's user id (subject of the row)
  status text not null default 'invited',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.invitations (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sessions (
  id text primary key,
  workspace_id text,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_members (
  id text primary key,
  workspace_id text not null,
  owner_id text, -- project member user id
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.task_steps (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.approvals (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.files (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.file_chunks (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.memory_items (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.integrations (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.devices (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.device_commands (
  id text primary key,
  workspace_id text not null,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.voice_assets (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id text primary key,
  workspace_id text,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id text primary key,
  workspace_id text,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.jobs (
  id text primary key,
  workspace_id text,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.usage (
  id text primary key,
  workspace_id text,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.llm_calls (
  id text primary key,
  workspace_id text,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Users/profiles in cloud mode mirror auth.users; managed server-side only.
create table if not exists public.users (
  id text primary key,
  workspace_id text,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_workspace_members_ws on public.workspace_members(workspace_id);
create index if not exists idx_workspace_members_user on public.workspace_members(owner_id);
create index if not exists idx_conversations_owner on public.conversations(owner_id);
create index if not exists idx_messages_owner on public.messages(owner_id);
create index if not exists idx_tasks_workspace on public.tasks(workspace_id);
create index if not exists idx_approvals_workspace on public.approvals(workspace_id);
create index if not exists idx_files_owner on public.files(owner_id);
create index if not exists idx_memory_owner on public.memory_items(owner_id);
create index if not exists idx_audit_workspace on public.audit_events(workspace_id);
create index if not exists idx_audit_created on public.audit_events(created_at desc);
create index if not exists idx_jobs_workspace on public.jobs(workspace_id);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'workspaces','workspace_members','invitations','sessions','projects','project_members',
    'conversations','messages','tasks','task_steps','approvals','files','file_chunks',
    'memory_items','integrations','devices','device_commands','voice_assets','audit_events',
    'notifications','jobs','usage','llm_calls','users'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- Helper: is the caller an active member of the workspace?
create or replace function public.is_workspace_member(ws text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws
      and m.owner_id = auth.uid()::text
      and coalesce(m.data->>'status', m.status, '') = 'active'
      and m.deleted_at is null
  );
$$;

-- Helper: is the caller the workspace owner?
create or replace function public.is_workspace_owner(ws text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspaces w where w.id = ws and w.owner_id = auth.uid()::text);
$$;

-- Workspaces: members read; owner manages.
create policy workspaces_select on public.workspaces for select using (owner_id = auth.uid()::text or public.is_workspace_member(id));
create policy workspaces_mutate on public.workspaces for all using (owner_id = auth.uid()::text) with check (owner_id = auth.uid()::text);

-- Members/invitations/projects: owner manages; members read own membership; project membership controls project rows.
create policy members_select on public.workspace_members for select using (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id));
create policy members_owner on public.workspace_members for all using (public.is_workspace_owner(workspace_id)) with check (public.is_workspace_owner(workspace_id));

create policy invitations_owner on public.invitations for all using (public.is_workspace_owner(workspace_id)) with check (public.is_workspace_owner(workspace_id));

-- Private-by-default personal tables: only the owner of the row may read or write.
do $$
declare t text;
begin
  foreach t in array array[
    'sessions','conversations','messages','approvals','files','file_chunks','memory_items',
    'integrations','devices','voice_assets','users'
  ] loop
    execute format('create policy %I_owner_only on public.%I for all using (owner_id = auth.uid()::text) with check (owner_id = auth.uid()::text)', t, t);
  end loop;
end $$;

-- Workspace-scoped shared tables: active workspace members may read; owner/creator may write.
do $$
declare t text;
begin
  foreach t in array array['projects','project_members','tasks','task_steps','notifications'] loop
    execute format('create policy %I_member_read on public.%I for select using (public.is_workspace_member(workspace_id))', t, t);
    execute format('create policy %I_owner_write on public.%I for all using (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id)) with check (public.is_workspace_member(workspace_id))', t, t);
  end loop;
end $$;

-- Device commands: owner only.
create policy device_commands_owner on public.device_commands for all using (public.is_workspace_owner(workspace_id) or owner_id = auth.uid()::text) with check (public.is_workspace_owner(workspace_id) or owner_id = auth.uid()::text);

-- Audit events: immutable to clients; only owner can read. Inserts happen server-side with service role.
create policy audit_owner_read on public.audit_events for select using (public.is_workspace_owner(workspace_id));
revoke update, delete on public.audit_events from authenticated, anon;

-- Jobs/usage/llm_calls/notifications: server-managed; owner reads.
create policy jobs_owner on public.jobs for select using (public.is_workspace_owner(workspace_id));
create policy usage_owner on public.usage for select using (public.is_workspace_owner(workspace_id));
create policy llm_calls_owner on public.llm_calls for select using (public.is_workspace_owner(workspace_id));
create policy notifications_owner on public.notifications for select using (public.is_workspace_owner(workspace_id) or owner_id = auth.uid()::text);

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
