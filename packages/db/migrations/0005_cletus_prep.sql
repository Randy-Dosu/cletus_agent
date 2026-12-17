-- Cletus Prep data is accessible only through the server's authorization checks.
-- In particular, published quizzes and pseudonymous scores are selectively returned
-- by the API, never exposed directly through PostgREST.
do $$
declare t text;
begin
  foreach t in array array['prep_quizzes', 'prep_attempts', 'prep_activity'] loop
    execute format('create table if not exists public.%I (id text primary key, workspace_id text, owner_id text, data jsonb not null default ''{}''::jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now())', t);
    execute format('create index if not exists idx_%s_owner on public.%I(owner_id)', t, t);
    execute format('create index if not exists idx_%s_workspace on public.%I(workspace_id)', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
