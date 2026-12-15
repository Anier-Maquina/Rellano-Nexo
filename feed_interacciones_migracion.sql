-- Ejecutar después de feed_dual_supabase.sql.
begin;

alter table public.rellano_feed_posts
  add column if not exists category text not null default 'Aviso',
  add column if not exists image_path text,
  add column if not exists background_color text,
  add column if not exists text_on_image boolean not null default false;

alter table public.rellano_feed_posts
  drop constraint if exists rellano_feed_posts_body_check,
  add constraint rellano_feed_posts_body_check
    check (char_length(btrim(body)) between 0 and 3000
      and (char_length(btrim(body)) > 0 or image_path is not null)),
  add constraint rellano_feed_posts_category_check
    check (category in ('Aviso', 'Evento', 'Recomendación', 'Petición')),
  add constraint rellano_feed_posts_image_path_check
    check (image_path is null or (
      image_path ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}\.jpg$'
      and split_part(image_path, '/', 1) = author_id::text
    )),
  add constraint rellano_feed_posts_text_on_image_check
    check (not text_on_image or image_path is not null),
  add constraint rellano_feed_posts_background_color_check
    check (background_color is null or background_color ~ '^#[0-9A-Fa-f]{6}$');

grant insert (category, image_path, background_color, text_on_image)
  on public.rellano_feed_posts to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rellano-feed-media', 'rellano-feed-media', false, 1048576, array['image/jpeg'])
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create function public.rellano_feed_media_is_unattached(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
    and pg_catalog.split_part(p_path, '/', 1) = auth.uid()::text
    and not exists (
      select 1 from public.rellano_feed_posts p where p.image_path = p_path
    )
$$;
revoke all on function public.rellano_feed_media_is_unattached(text) from public, anon, authenticated;
grant execute on function public.rellano_feed_media_is_unattached(text) to authenticated;

create policy "feed_media_read_visible_posts" on storage.objects
  for select to authenticated using (
    bucket_id = 'rellano-feed-media'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (select 1 from public.rellano_feed_posts p where p.image_path = name)
    )
  );
create policy "feed_media_upload_own" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'rellano-feed-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "feed_media_delete_unattached_own" on storage.objects
  for delete to authenticated using (
    bucket_id = 'rellano-feed-media'
    and public.rellano_feed_media_is_unattached(name)
  );

drop policy "feed_posts_insert" on public.rellano_feed_posts;
create policy "feed_posts_insert" on public.rellano_feed_posts
  for insert to authenticated with check (
    author_id = (select auth.uid())
    and (
      (visibility = 'public' and (community_id is null or community_id = (select public.rellano_feed_current_community())))
      or (visibility = 'community' and community_id = (select public.rellano_feed_current_community()))
    )
    and (
      image_path is null
      or exists (
        select 1 from storage.objects o
        where o.bucket_id = 'rellano-feed-media' and o.name = image_path
      )
    )
  );

create table public.rellano_feed_post_likes (
  post_id uuid not null references public.rellano_feed_posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.rellano_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table public.rellano_feed_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.rellano_feed_posts(id) on delete cascade,
  author_id uuid not null default auth.uid() references public.rellano_profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index rellano_feed_comments_post_created
  on public.rellano_feed_comments (post_id, created_at, id);

alter table public.rellano_feed_post_likes enable row level security;
alter table public.rellano_feed_comments enable row level security;
revoke all on public.rellano_feed_post_likes, public.rellano_feed_comments from public, anon, authenticated;
grant select, insert, delete on public.rellano_feed_post_likes to authenticated;
grant select, insert on public.rellano_feed_comments to authenticated;

create policy "feed_post_likes_read_visible_posts" on public.rellano_feed_post_likes
  for select to authenticated using (
    exists (select 1 from public.rellano_feed_posts p where p.id = post_id)
  );
create policy "feed_post_likes_insert_own_visible_posts" on public.rellano_feed_post_likes
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.rellano_feed_posts p where p.id = post_id)
  );
create policy "feed_post_likes_delete_own" on public.rellano_feed_post_likes
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "feed_comments_read_visible_posts" on public.rellano_feed_comments
  for select to authenticated using (
    exists (select 1 from public.rellano_feed_posts p where p.id = post_id)
  );
create policy "feed_comments_insert_own_visible_posts" on public.rellano_feed_comments
  for insert to authenticated with check (
    author_id = (select auth.uid())
    and exists (select 1 from public.rellano_feed_posts p where p.id = post_id)
  );

notify pgrst, 'reload schema';
commit;
