-- Match the already-applied Supabase migration:
-- 20261214171216_least_privilege_table_grants
-- Keep only the table privileges required by the Pixel Lazuli client.

begin;

revoke all privileges on table public.profiles from anon, authenticated;
revoke all privileges on table public.cloud_projects from anon, authenticated;
revoke all privileges on table public.marketplace_assets from anon, authenticated;

grant select, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.cloud_projects to authenticated;
grant select on table public.marketplace_assets to anon;
grant select, insert, update, delete on table public.marketplace_assets to authenticated;

commit;
