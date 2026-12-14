create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.cloud_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  local_project_id text not null,
  title text not null,
  category text not null check (category in ('drawing','animation','character','story')),
  object_path text not null,
  thumbnail_path text,
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, local_project_id),
  unique(object_path)
);
create table if not exists public.marketplace_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  asset_type text not null check (asset_type in ('character','background','object','brush','template','animation')),
  object_path text not null unique,
  preview_path text,
  mime_type text not null,
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  license text not null default 'personal-use' check (license in ('personal-use','commercial-use','cc0')),
  status text not null default 'draft' check (status in ('draft','published','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cloud_projects_owner_updated_idx on public.cloud_projects(owner_id, updated_at desc);
create index if not exists marketplace_assets_status_created_idx on public.marketplace_assets(status, created_at desc);
create index if not exists marketplace_assets_owner_idx on public.marketplace_assets(owner_id);
alter table public.profiles enable row level security;
alter table public.cloud_projects enable row level security;
alter table public.marketplace_assets enable row level security;
create policy "Profiles: read own" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "Profiles: update own" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "Cloud projects: owner access" on public.cloud_projects for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "Marketplace: published assets readable" on public.marketplace_assets for select to anon, authenticated using (status = 'published');
create policy "Marketplace: owner manages assets" on public.marketplace_assets for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create or replace function public.handle_new_user()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created_pixel_lazuli after insert on auth.users for each row execute function public.handle_new_user();
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
('user-project-files','user-project-files',false,52428800,array['application/json','image/png','image/jpeg','image/webp','image/gif','video/webm','video/mp4']),
('marketplace-assets','marketplace-assets',false,20971520,array['image/png','image/jpeg','image/webp','image/gif','application/json'])
on conflict (id) do nothing;
create policy "Private project files: owner read" on storage.objects for select to authenticated using (bucket_id='user-project-files' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Private project files: owner upload" on storage.objects for insert to authenticated with check (bucket_id='user-project-files' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Private project files: owner update" on storage.objects for update to authenticated using (bucket_id='user-project-files' and (storage.foldername(name))[1]=(select auth.uid())::text) with check (bucket_id='user-project-files' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Private project files: owner delete" on storage.objects for delete to authenticated using (bucket_id='user-project-files' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Marketplace objects: published read" on storage.objects for select to anon, authenticated using (bucket_id='marketplace-assets' and exists (select 1 from public.marketplace_assets a where a.object_path=name and a.status='published'));
create policy "Marketplace objects: owner upload" on storage.objects for insert to authenticated with check (bucket_id='marketplace-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Marketplace objects: owner update" on storage.objects for update to authenticated using (bucket_id='marketplace-assets' and (storage.foldername(name))[1]=(select auth.uid())::text) with check (bucket_id='marketplace-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Marketplace objects: owner delete" on storage.objects for delete to authenticated using (bucket_id='marketplace-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
