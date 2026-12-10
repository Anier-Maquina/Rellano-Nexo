-- Ejecutar una vez después de comunidad_supabase.sql y comunidades_vecinales_supabase.sql.
-- No modifica el tablón existente ni asigna sus publicaciones anteriores.
begin;

create table public.rellano_feed_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.rellano_profiles(id) on delete cascade,
  community_id uuid references public.rellano_buildings(id),
  visibility text not null check (visibility in ('public', 'community')),
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now(),
  check (visibility <> 'community' or community_id is not null)
);

alter table public.rellano_feed_posts enable row level security;
revoke all on public.rellano_feed_posts from public, anon, authenticated;
grant select, delete on public.rellano_feed_posts to authenticated;
grant insert (community_id, visibility, body) on public.rellano_feed_posts to authenticated;
grant update (body) on public.rellano_feed_posts to authenticated;

-- Ambas direcciones de las amistades aceptadas se consultan en el recorrido.
create index rellano_feed_friends_requester
  on public.rellano_friendships (requester_id, addressee_id) where status = 'accepted';
create index rellano_feed_friends_addressee
  on public.rellano_friendships (addressee_id, requester_id) where status = 'accepted';
create index rellano_feed_public_author_created
  on public.rellano_feed_posts (author_id, created_at desc, id desc) where visibility = 'public';
create index rellano_feed_public_created
  on public.rellano_feed_posts (created_at desc, id desc) where visibility = 'public';
create index rellano_feed_community_created
  on public.rellano_feed_posts (community_id, created_at desc, id desc) where visibility = 'community';

-- No se concede acceso directo a la tabla de domicilios ni a los bloqueos.
create function public.rellano_feed_current_community()
returns uuid language sql stable security definer set search_path = ''
as $$
  select r.building_id
  from public.rellano_residences r
  join public.rellano_buildings b on b.id = r.building_id and b.active
  where r.user_id = auth.uid()
$$;

-- Moderación es opcional; si se instala más tarde, se aplican los bloqueos.
create function public.rellano_feed_pair_blocked(p_a uuid, p_b uuid)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
begin
  if pg_catalog.to_regclass('public.rellano_user_blocks') is null then return false; end if;
  return exists (
    select 1 from public.rellano_user_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
end;
$$;

-- Solo expone autores de publicaciones públicas visibles, no el grafo de amistades.
-- SECURITY DEFINER es necesario porque las amistades de terceros están protegidas por RLS.
create function public.rellano_feed_public_authors()
returns setof uuid language sql stable security definer set search_path = ''
as $$
  with direct as (
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end as user_id
    from public.rellano_friendships f
    where auth.uid() is not null and f.status = 'accepted'
      and auth.uid() in (f.requester_id, f.addressee_id)
      and not public.rellano_feed_pair_blocked(f.requester_id, f.addressee_id)
  ),
  second_level as (
    select case when f.requester_id = d.user_id then f.addressee_id else f.requester_id end as user_id
    from direct d
    join public.rellano_friendships f on d.user_id in (f.requester_id, f.addressee_id)
    where f.status = 'accepted'
      and not public.rellano_feed_pair_blocked(f.requester_id, f.addressee_id)
  ),
  candidates as (
    select auth.uid() as user_id where auth.uid() is not null
    union select user_id from direct
    union select user_id from second_level
  )
  select c.user_id from candidates c
  where not public.rellano_feed_pair_blocked(auth.uid(), c.user_id)
    and exists (
      select 1 from public.rellano_feed_posts p
      where p.author_id = c.user_id and p.visibility = 'public'
    )
$$;

create function public.rellano_feed_author_unblocked(p_author uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and not public.rellano_feed_pair_blocked(auth.uid(), p_author)
$$;

revoke all on function public.rellano_feed_pair_blocked(uuid, uuid) from public, anon, authenticated;
revoke all on function public.rellano_feed_current_community() from public, anon;
revoke all on function public.rellano_feed_public_authors() from public, anon;
revoke all on function public.rellano_feed_author_unblocked(uuid) from public, anon;
grant execute on function public.rellano_feed_current_community() to authenticated;
grant execute on function public.rellano_feed_public_authors() to authenticated;
grant execute on function public.rellano_feed_author_unblocked(uuid) to authenticated;

create policy "feed_posts_read" on public.rellano_feed_posts
  for select to authenticated using (
    (visibility = 'public' and (author_id = (select auth.uid())
      or author_id in (select public.rellano_feed_public_authors())))
    or (visibility = 'community'
      and community_id = (select public.rellano_feed_current_community())
      and public.rellano_feed_author_unblocked(author_id))
  );

create policy "feed_posts_insert" on public.rellano_feed_posts
  for insert to authenticated with check (
    author_id = (select auth.uid())
    and (
      (visibility = 'public' and (community_id is null or community_id = (select public.rellano_feed_current_community())))
      or (visibility = 'community' and community_id = (select public.rellano_feed_current_community()))
    )
  );

create policy "feed_posts_update_owner" on public.rellano_feed_posts
  for update to authenticated using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));
create policy "feed_posts_delete_owner" on public.rellano_feed_posts
  for delete to authenticated using (author_id = (select auth.uid()));

-- Consultar con visibility = 'public' o visibility = 'community'; RLS limita ambos modos.
-- Orden recomendado: created_at desc, id desc.
notify pgrst, 'reload schema';
commit;
