-- Private storage policies. Objects are namespaced by workspace/user path segments:
--   uploads/{workspaceId}/{userId}/..., artifacts/{workspaceId}/{userId}/...,
--   voice-assets/{workspaceId}/{userId}/...
-- Service role handles writes server-side; client reads use short-lived signed URLs.

do $$
declare b text;
begin
  foreach b in array array['uploads','artifacts','project-knowledge','audio','voice-assets'] loop
    execute format('drop policy if exists %I_owner_files on storage.objects', b);
    execute format($f$
      create policy %I_owner_files on storage.objects
      for select using (
        bucket_id = %L
        and split_part(name, '/', 2) = auth.uid()::text
      )
    $f$, b, b);
  end loop;
end $$;

-- Voice assets are owner-only: additionally enforce first path segment equals workspace owner check.
drop policy if exists voice_assets_owner_only on storage.objects;
create policy voice_assets_owner_only on storage.objects
for all using (bucket_id = 'voice-assets' and split_part(name, '/', 2) = auth.uid()::text)
with check (bucket_id = 'voice-assets' and split_part(name, '/', 2) = auth.uid()::text);
