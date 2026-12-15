-- Phase 11: change-control registry (policy/classification/retention/provider/tenant changes).
-- Same document-store layout as other tables: domain record in `data`, mirrored workspace/owner columns for RLS.

do $$
declare t text;
begin
  foreach t in array array['change_records'] loop
    execute format('create table if not exists public.%I (id text primary key, workspace_id text not null, owner_id text, data jsonb not null default ''{}''::jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now())', t);
    execute format('create index if not exists idx_%s_workspace on public.%I(workspace_id)', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists %I_owner on public.%I', t, t);
    execute format('create policy %I_owner on public.%I for all using (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id)) with check (owner_id = auth.uid()::text or public.is_workspace_owner(workspace_id))', t, t);
  end loop;
end $$;
