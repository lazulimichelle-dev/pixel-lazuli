drop policy if exists "Marketplace: published assets readable" on public.marketplace_assets;
drop policy if exists "Marketplace: owner manages assets" on public.marketplace_assets;
create policy "Marketplace: read published or own assets" on public.marketplace_assets for select to anon, authenticated using (status='published' or (select auth.uid())=owner_id);
create policy "Marketplace: owner inserts assets" on public.marketplace_assets for insert to authenticated with check ((select auth.uid())=owner_id);
create policy "Marketplace: owner updates assets" on public.marketplace_assets for update to authenticated using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
create policy "Marketplace: owner deletes assets" on public.marketplace_assets for delete to authenticated using ((select auth.uid())=owner_id);
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.cloud_projects to authenticated;
grant select on public.marketplace_assets to anon, authenticated;
grant insert, update, delete on public.marketplace_assets to authenticated;
drop policy if exists "Marketplace objects: published read" on storage.objects;
create policy "Marketplace objects: published or owner read" on storage.objects for select to anon, authenticated
using (bucket_id='marketplace-assets' and ((storage.foldername(name))[1]=(select auth.uid())::text or exists (select 1 from public.marketplace_assets a where a.object_path=name and a.status='published')));
