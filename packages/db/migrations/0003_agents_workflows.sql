-- Phase 9: specialized agents, workflow templates and workflow runs.
-- Same document-store layout as other tables: domain record in `data`, mirrored workspace/owner columns for RLS.

create table if not exists public.agents (
  id text primary key,
  workspace_id text not null,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workflow_templates (
  id text primary key,
  workspace_id text not null,
  owner_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workflow_runs (
  id text primary key,
  workspace_id text not null,
  owner_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_agents_workspace on public.agents(workspace_id);
create index if not exists idx_workflow_templates_workspace on public.workflow_templates(workspace_id);
create index if not exists idx_workflow_runs_workspace on public.workflow_runs(workspace_id);
create index if not exists idx_workflow_runs_owner on public.workflow_runs(owner_id);

alter table public.agents enable row level security;
alter table public.agents force row level security;
alter table public.workflow_templates enable row level security;
alter table public.workflow_templates force row level security;
alter table public.workflow_runs enable row level security;
alter table public.workflow_runs force row level security;

-- Agents: workspace members may read; workspace owner manages.
drop policy if exists agents_member_read on public.agents;
create policy agents_member_read on public.agents for select using (public.is_workspace_member(workspace_id) or public.is_workspace_owner(workspace_id));
drop policy if exists agents_owner_write on public.agents;
create policy agents_owner_write on public.agents for all using (public.is_workspace_owner(workspace_id)) with check (public.is_workspace_owner(workspace_id));

-- Workflow templates: workspace members may read; owner creates/manages.
drop policy if exists workflow_templates_member_read on public.workflow_templates;
create policy workflow_templates_member_read on public.workflow_templates for select using (public.is_workspace_member(workspace_id) or public.is_workspace_owner(workspace_id));
drop policy if exists workflow_templates_owner_write on public.workflow_templates;
create policy workflow_templates_owner_write on public.workflow_templates for all using (public.is_workspace_owner(workspace_id) or owner_id = auth.uid()::text) with check (public.is_workspace_owner(workspace_id) or owner_id = auth.uid()::text);

-- Workflow runs: private to their owner (or the workspace owner).
drop policy if exists workflow_runs_owner on public.workflow_runs;
create policy workflow_runs_owner on public.workflow_runs for all using (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id)) with check (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id));

-- Phase 9 additions: agent runs, developer actions, decision reports.
do $$
declare t text;
begin
  foreach t in array array['agent_runs','dev_actions','decision_reports'] loop
    execute format('create table if not exists public.%I (id text primary key, workspace_id text not null, owner_id text, data jsonb not null default ''{}''::jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now())', t);
    execute format('create index if not exists idx_%s_workspace on public.%I(workspace_id)', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists %I_owner on public.%I', t, t);
    execute format('create policy %I_owner on public.%I for all using (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id)) with check (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id))', t, t);
  end loop;
end $$;
