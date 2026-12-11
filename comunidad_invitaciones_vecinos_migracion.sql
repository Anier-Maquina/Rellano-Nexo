-- Ejecutar después de comunidad_vecinal_gobernanza_migracion.sql y perfil_usuario_migracion.sql.
-- Se puede ejecutar varias veces sin perder datos: solo crea lo que falta y las funciones se actualizan.
-- Registra a los usuarios que comprueban la dirección de una comunidad existente para que su
-- administrador pueda verlos e invitarlos. El código solo lo recibe quien ha sido invitado.
begin;

-- Comprobaciones previas: aborta con un mensaje claro si falta alguna migración anterior.
do $$
declare missing text[] := array[]::text[];
begin
  if pg_catalog.to_regclass('public.rellano_buildings') is null then missing := missing || 'tabla rellano_buildings (comunidades_vecinales_supabase.sql)'; end if;
  if pg_catalog.to_regclass('public.rellano_residences') is null then missing := missing || 'tabla rellano_residences (comunidades_vecinales_supabase.sql)'; end if;
  if pg_catalog.to_regclass('public.rellano_residence_requests') is null then missing := missing || 'tabla rellano_residence_requests (comunidad_vecinal_gobernanza_migracion.sql)'; end if;
  if pg_catalog.to_regclass('public.rellano_profiles') is null then missing := missing || 'tabla rellano_profiles (comunidad_supabase.sql)'; end if;
  if pg_catalog.to_regprocedure('public.rellano_find_building(text,text,text,text)') is null then missing := missing || 'función rellano_find_building'; end if;
  if pg_catalog.to_regprocedure('public.rellano_address_key(text)') is null then missing := missing || 'función rellano_address_key'; end if;
  if pg_catalog.to_regclass('public.rellano_profiles') is not null and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'rellano_profiles' and column_name = 'avatar_path'
  ) then missing := missing || 'columna rellano_profiles.avatar_path (perfil_usuario_migracion.sql)'; end if;
  if pg_catalog.to_regclass('public.rellano_buildings') is not null and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'rellano_buildings' and column_name = 'invitation_code'
  ) then missing := missing || 'columna rellano_buildings.invitation_code'; end if;
  if cardinality(missing) > 0 then
    raise exception 'Faltan requisitos previos: %. Ejecuta antes las migraciones indicadas.', array_to_string(missing, ', ');
  end if;
end;
$$;

create table if not exists public.rellano_residence_prospects (
  user_id uuid primary key references auth.users(id) on delete cascade,
  building_id uuid not null references public.rellano_buildings(id) on delete cascade,
  created_at timestamptz not null default now(),
  invited_at timestamptz,
  invited_by uuid references auth.users(id) on delete set null
);
create index if not exists rellano_residence_prospects_building on public.rellano_residence_prospects (building_id, created_at);
alter table public.rellano_residence_prospects enable row level security;
revoke all on public.rellano_residence_prospects from public, anon, authenticated;

-- Se llama al comprobar la dirección. Devuelve si hay comunidad; si no la hay, olvida el interés anterior.
create or replace function public.rellano_register_residence_interest(p_street text, p_city text, p_postal text, p_country text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); target uuid;
begin
  if uid is null then raise exception 'Se requiere una sesión'; end if;
  perform public.rellano_find_building(p_street, p_city, p_postal, p_country);
  select id into target from public.rellano_buildings
    where active and street_key = public.rellano_address_key(p_street)
      and city_key = public.rellano_address_key(p_city)
      and postal_key = public.rellano_address_key(p_postal)
      and country_key = public.rellano_address_key(p_country);
  if target is null or exists (select 1 from public.rellano_residences where user_id = uid and building_id = target) then
    delete from public.rellano_residence_prospects where user_id = uid;
    return false;
  end if;
  insert into public.rellano_residence_prospects (user_id, building_id) values (uid, target)
  on conflict (user_id) do update
    set building_id = excluded.building_id,
        created_at = case when public.rellano_residence_prospects.building_id = excluded.building_id
          then public.rellano_residence_prospects.created_at else now() end,
        invited_at = case when public.rellano_residence_prospects.building_id = excluded.building_id
          then public.rellano_residence_prospects.invited_at else null end,
        invited_by = case when public.rellano_residence_prospects.building_id = excluded.building_id
          then public.rellano_residence_prospects.invited_by else null end;
  return true;
end;
$$;

-- Personas con la dirección de la comunidad que aún no son vecinos. Solo para su administrador.
create or replace function public.rellano_residence_prospects()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); target uuid;
begin
  if uid is null then raise exception 'Se requiere una sesión'; end if;
  select b.id into target from public.rellano_buildings b where b.active and b.admin_id = uid;
  if target is null then return '[]'::jsonb; end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', p.user_id,
      'name', coalesce(pr.display_name, 'Vecino'),
      'avatar_path', pr.avatar_path,
      'created_at', p.created_at,
      'invited', p.invited_at is not null,
      'requested', exists (select 1 from public.rellano_residence_requests q
        where q.requester_id = p.user_id and q.building_id = target and q.status = 'pending')
    ) order by p.created_at desc)
    from public.rellano_residence_prospects p
    left join public.rellano_profiles pr on pr.id = p.user_id
    where p.building_id = target
      and not exists (select 1 from public.rellano_residences r where r.user_id = p.user_id and r.building_id = target)
  ), '[]'::jsonb);
end;
$$;

create or replace function public.rellano_invite_prospect(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); target uuid;
begin
  if uid is null or p_user is null then raise exception 'Se requiere una sesión'; end if;
  select b.id into target from public.rellano_buildings b where b.active and b.admin_id = uid for update;
  if target is null then raise exception 'No puedes invitar a vecinos a esta comunidad'; end if;
  update public.rellano_residence_prospects set invited_at = now(), invited_by = uid
    where user_id = p_user and building_id = target;
  if not found then raise exception 'La persona ya no está disponible para invitar'; end if;
end;
$$;

-- Código de la comunidad para quien ha recibido la invitación del administrador.
create or replace function public.rellano_my_invitation()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select pg_catalog.jsonb_build_object('invitation_code', b.invitation_code)
  from public.rellano_residence_prospects p
  join public.rellano_buildings b on b.id = p.building_id and b.active
  where p.user_id = auth.uid() and p.invited_at is not null
    and not exists (select 1 from public.rellano_residences r where r.user_id = p.user_id and r.building_id = b.id)
$$;

revoke all on function public.rellano_register_residence_interest(text,text,text,text) from public, anon;
revoke all on function public.rellano_residence_prospects() from public, anon;
revoke all on function public.rellano_invite_prospect(uuid) from public, anon;
revoke all on function public.rellano_my_invitation() from public, anon;
grant execute on function public.rellano_register_residence_interest(text,text,text,text) to authenticated;
grant execute on function public.rellano_residence_prospects() to authenticated;
grant execute on function public.rellano_invite_prospect(uuid) to authenticated;
grant execute on function public.rellano_my_invitation() to authenticated;

-- Preferencias del perfil que deben conservarse al volver a iniciar sesión.
alter table public.rellano_profiles add column if not exists notifications_enabled boolean not null default true;

-- Solo se borran las versiones antiguas, cuyo tipo de retorno o firma no se puede modificar con create or replace.
do $$
begin
  if pg_catalog.to_regprocedure('public.rellano_get_my_profile()') is not null
    and pg_catalog.pg_get_function_result('public.rellano_get_my_profile()'::regprocedure) not like '%notifications_enabled%' then
    drop function public.rellano_get_my_profile();
  end if;
  if pg_catalog.to_regprocedure('public.rellano_save_profile(text,text)') is not null then
    drop function public.rellano_save_profile(text, text);
  end if;
end;
$$;

create or replace function public.rellano_get_my_profile()
returns table (display_name text, avatar_path text, notifications_enabled boolean)
language sql stable security definer set search_path = ''
as $$
  select p.display_name, p.avatar_path, p.notifications_enabled from public.rellano_profiles p where p.id = auth.uid();
$$;

create or replace function public.rellano_save_profile(p_name text, p_avatar_path text, p_notifications boolean default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    raise exception 'Nombre no válido';
  end if;
  if p_avatar_path is not null and (split_part(p_avatar_path, '/', 1) <> auth.uid()::text
    or char_length(p_avatar_path) > 200
    or not exists (select 1 from storage.objects o where o.bucket_id = 'rellano-avatars' and o.name = p_avatar_path)) then
    raise exception 'Foto no válida';
  end if;
  insert into public.rellano_profiles (id, display_name, avatar_path, notifications_enabled)
  values (auth.uid(), btrim(p_name), p_avatar_path, coalesce(p_notifications, true))
  on conflict (id) do update
    set display_name = excluded.display_name,
        avatar_path = coalesce(excluded.avatar_path, public.rellano_profiles.avatar_path),
        notifications_enabled = coalesce(p_notifications, public.rellano_profiles.notifications_enabled),
        updated_at = now();
end;
$$;

revoke all on function public.rellano_get_my_profile() from public, anon;
revoke all on function public.rellano_save_profile(text, text, boolean) from public, anon;
grant execute on function public.rellano_get_my_profile() to authenticated;
grant execute on function public.rellano_save_profile(text, text, boolean) to authenticated;

commit;
