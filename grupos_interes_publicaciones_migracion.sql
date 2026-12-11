-- Ejecutar una vez después de grupos_interes_supabase.sql.
-- Añade grupos privados/públicos y las publicaciones (debates) de cada grupo.
begin;

alter table public.rellano_interest_groups
  add column if not exists is_private boolean not null default false;

create function public.rellano_set_interest_group_privacy(p_group uuid, p_private boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or p_group is null or p_private is null then
    raise exception 'Solicitud no válida';
  end if;
  update public.rellano_interest_groups set is_private = p_private
  where id = p_group and owner_id = auth.uid();
  if not found then raise exception 'No tienes permiso para cambiar la privacidad'; end if;
end;
$$;

create table public.rellano_interest_posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.rellano_interest_groups(id) on delete cascade,
  author_id uuid not null references public.rellano_profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index rellano_interest_posts_group_idx on public.rellano_interest_posts (group_id, created_at desc);
alter table public.rellano_interest_posts enable row level security;
revoke all on public.rellano_interest_posts from public, anon, authenticated;
grant select on public.rellano_interest_posts to authenticated;
-- Los grupos públicos los ve cualquiera con sesión; los privados, solo sus miembros aceptados.
create policy "interest_posts_read" on public.rellano_interest_posts
  for select to authenticated using (
    exists (
      select 1 from public.rellano_interest_groups g
      where g.id = group_id
        and (
          not g.is_private
          or g.owner_id = (select auth.uid())
          or exists (
            select 1 from public.rellano_interest_members m
            where m.group_id = g.id and m.user_id = (select auth.uid()) and m.status = 'accepted'
          )
        )
    )
  );

-- Solo publican los miembros que el administrador ya ha aceptado.
create function public.rellano_create_interest_post(p_group uuid, p_body text)
returns public.rellano_interest_posts language plpgsql security definer set search_path = ''
as $$
declare result public.rellano_interest_posts;
begin
  if auth.uid() is null or p_group is null or p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then
    raise exception 'Publicación no válida';
  end if;
  if not exists (
    select 1 from public.rellano_interest_members
    where group_id = p_group and user_id = auth.uid() and status = 'accepted'
  ) then
    raise exception 'Solo los miembros aprobados pueden publicar';
  end if;
  insert into public.rellano_interest_posts (group_id, author_id, body)
  values (p_group, auth.uid(), btrim(p_body)) returning * into result;
  return result;
end;
$$;

revoke all on function public.rellano_set_interest_group_privacy(uuid, boolean) from public, anon;
revoke all on function public.rellano_create_interest_post(uuid, text) from public, anon;
grant execute on function public.rellano_set_interest_group_privacy(uuid, boolean) to authenticated;
grant execute on function public.rellano_create_interest_post(uuid, text) to authenticated;

commit;
