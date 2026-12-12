create extension if not exists pgcrypto;

create table if not exists public.parallax_assets (
  id uuid primary key default gen_random_uuid(),
  section_key text not null check (section_key in ('hero', 'couple', 'event', 'gallery', 'footer')),
  asset_name text not null,
  image_url text not null,
  pos_x numeric not null default 50,
  pos_y numeric not null default 50,
  scale numeric not null default 1.0,
  rotate numeric not null default 0,
  z_index integer not null default 10,
  parallax_speed numeric not null default 0.2,
  ambient_float boolean not null default true,
  is_visible boolean not null default true
);

alter table public.parallax_assets enable row level security;

create policy "Public can view parallax assets"
  on public.parallax_assets
  for select
  using (true);

create policy "Authenticated can insert parallax assets"
  on public.parallax_assets
  for insert
  to authenticated
  with check (true);

create policy "Authenticated can update parallax assets"
  on public.parallax_assets
  for update
  to authenticated
  using (true)
  with check (true);

create policy "Authenticated can delete parallax assets"
  on public.parallax_assets
  for delete
  to authenticated
  using (true);

-- Reuse the existing invite bucket so free-plan projects don't need a second bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'invite',
  'invite',
  true,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/webm']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = greatest(storage.buckets.file_size_limit, excluded.file_size_limit),
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Public can view invite bucket"
  on storage.objects
  for select
  using (bucket_id = 'invite');

create policy "Authenticated can upload invite bucket"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'invite');

create policy "Authenticated can update invite bucket"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'invite')
  with check (bucket_id = 'invite');

create policy "Authenticated can delete invite bucket"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'invite');
