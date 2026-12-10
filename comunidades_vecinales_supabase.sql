-- Ejecutar una vez después de comunidad_supabase.sql.
-- Los datos previos no se asignan automáticamente a ninguna comunidad.
begin;

create table public.rellano_buildings (
  id uuid primary key default gen_random_uuid(),
  street_key text not null,
  city_key text not null,
  postal_key text not null,
  country_key text not null,
  invitation_code text not null,
  admin_id uuid references auth.users(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (not active or admin_id is not null)
);
create unique index rellano_buildings_active_address
  on public.rellano_buildings (street_key, city_key, postal_key, country_key)
  where active;

create table public.rellano_residences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  building_id uuid not null references public.rellano_buildings(id),
  street text not null,
  city text not null,
  postal_code text not null,
  country text not null,
  joined_at timestamptz not null default now()
);
create index rellano_residences_building on public.rellano_residences (building_id);

create table public.rellano_admin_elections (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.rellano_buildings(id),
  candidate_id uuid references auth.users(id) on delete set null,
  proposer_id uuid references auth.users(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'elected', 'cancelled')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create unique index rellano_one_open_admin_election
  on public.rellano_admin_elections (building_id) where status = 'open';

create table public.rellano_admin_votes (
  election_id uuid not null references public.rellano_admin_elections(id),
  voter_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (election_id, voter_id)
);

alter table public.rellano_buildings enable row level security;
alter table public.rellano_residences enable row level security;
alter table public.rellano_admin_elections enable row level security;
alter table public.rellano_admin_votes enable row level security;
revoke all on public.rellano_buildings, public.rellano_residences,
  public.rellano_admin_elections, public.rellano_admin_votes from public, anon, authenticated;

create function public.rellano_address_key(value text)
returns text language sql immutable strict set search_path = ''
as $$ select pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(value), '\s+', ' ', 'g')) $$;

create function public.rellano_cancel_election_on_membership_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare target uuid;
begin
  target := case when tg_op = 'DELETE' then old.building_id else new.building_id end;
  perform 1 from public.rellano_buildings where id = target for update;
  update public.rellano_admin_elections set status = 'cancelled', completed_at = now()
    where building_id = target and status = 'open';
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger rellano_residence_change
  before insert or delete on public.rellano_residences
  for each row execute function public.rellano_cancel_election_on_membership_change();

-- Devuelve solo la existencia de una comunidad, nunca su código.
create function public.rellano_find_building(p_street text, p_city text, p_postal text, p_country text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  if p_street is null or char_length(btrim(p_street)) not between 1 and 150
    or p_city is null or char_length(btrim(p_city)) not between 1 and 100
    or p_postal is null or char_length(btrim(p_postal)) not between 1 and 20
    or p_country is null or char_length(btrim(p_country)) not between 2 and 100 then
    raise exception 'Dirección no válida';
  end if;
  return exists (
    select 1 from public.rellano_buildings b where b.active
      and b.street_key = public.rellano_address_key(p_street)
      and b.city_key = public.rellano_address_key(p_city)
      and b.postal_key = public.rellano_address_key(p_postal)
      and b.country_key = public.rellano_address_key(p_country)
  );
end;
$$;

create function public.rellano_set_residence(
  p_street text, p_city text, p_postal text, p_country text, p_action text, p_invitation text
) returns void language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  old_id uuid;
  target_id uuid;
  target_code text;
  key_street text;
  key_city text;
  key_postal text;
  key_country text;
begin
  if uid is null then raise exception 'Se requiere una sesión'; end if;
  -- La validación también comprueba límites y evita claves nulas.
  perform public.rellano_find_building(p_street, p_city, p_postal, p_country);
  key_street := public.rellano_address_key(p_street);
  key_city := public.rellano_address_key(p_city);
  key_postal := public.rellano_address_key(p_postal);
  key_country := public.rellano_address_key(p_country);
  if p_action not in ('create', 'join') or p_action is null then raise exception 'Acción no válida'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('residence:' || uid::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    pg_catalog.jsonb_build_array(key_street, key_city, key_postal, key_country)::text, 0));
  select building_id into old_id from public.rellano_residences where user_id = uid;
  select id into target_id from public.rellano_buildings
    where active and street_key = key_street and city_key = key_city
      and postal_key = key_postal and country_key = key_country;

  perform 1 from public.rellano_buildings where id in (old_id, target_id) order by id for update;
  if target_id is not null then
    select invitation_code into target_code
      from public.rellano_buildings where id = target_id and active;
    if not found then raise exception 'La comunidad ya no está disponible. Vuelve a intentarlo'; end if;
    if old_id is distinct from target_id and
      (p_action <> 'join' or p_invitation is null or p_invitation <> target_code) then
      raise exception 'Código de invitación incorrecto';
    end if;
  elsif p_action <> 'create' then
    raise exception 'No existe una comunidad para esta dirección';
  end if;

  if old_id is not null and old_id is distinct from target_id then
    if exists (select 1 from public.rellano_buildings where id = old_id and admin_id = uid and active) then
      if exists (select 1 from public.rellano_residences where building_id = old_id and user_id <> uid) then
        raise exception 'Debes transferir la administración antes de cambiar de comunidad';
      end if;
      update public.rellano_buildings set active = false, admin_id = null where id = old_id;
    end if;
    delete from public.rellano_residences where user_id = uid;
  end if;

  if target_id is null then
    insert into public.rellano_buildings (street_key, city_key, postal_key, country_key, invitation_code, admin_id)
    values (key_street, key_city, key_postal, key_country,
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), uid)
    returning id into target_id;
  end if;
  if old_id = target_id then
    update public.rellano_residences set street = btrim(p_street), city = btrim(p_city),
      postal_code = btrim(p_postal), country = btrim(p_country) where user_id = uid;
  else
    insert into public.rellano_residences (user_id, building_id, street, city, postal_code, country)
    values (uid, target_id, btrim(p_street), btrim(p_city), btrim(p_postal), btrim(p_country));
  end if;
end;
$$;

create function public.rellano_leave_residence()
returns void language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); old_id uuid;
begin
  if uid is null then raise exception 'Se requiere una sesión'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('residence:' || uid::text, 0));
  select building_id into old_id from public.rellano_residences where user_id = uid;
  if old_id is null then raise exception 'No perteneces a una comunidad'; end if;
  perform 1 from public.rellano_buildings where id = old_id for update;
  if exists (select 1 from public.rellano_buildings where id = old_id and admin_id = uid and active) then
    if exists (select 1 from public.rellano_residences where building_id = old_id and user_id <> uid) then
      raise exception 'Debes transferir la administración antes de cambiar de comunidad';
    end if;
    update public.rellano_buildings set active = false, admin_id = null where id = old_id;
  end if;
  delete from public.rellano_residences where user_id = uid;
end;
$$;

create function public.rellano_my_residence()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  select pg_catalog.jsonb_build_object(
    'street', r.street, 'city', r.city, 'postal_code', r.postal_code, 'country', r.country,
    'building_id', b.id, 'admin_id', b.admin_id,
    'invitation_code', case when b.admin_id = auth.uid() then b.invitation_code else null end
  ) into result
  from public.rellano_residences r join public.rellano_buildings b on b.id = r.building_id
  where r.user_id = auth.uid() and b.active;
  return result;
end;
$$;

create function public.rellano_start_admin_election(p_candidate uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare b public.rellano_buildings; election uuid;
begin
  if auth.uid() is null or p_candidate is null then raise exception 'Solicitud no válida'; end if;
  select building.* into b from public.rellano_buildings building
    join public.rellano_residences r on r.building_id = building.id
    where r.user_id = auth.uid() and building.active for update of building;
  if not found then raise exception 'No perteneces a una comunidad'; end if;
  if not exists (select 1 from public.rellano_residences where user_id = auth.uid() and building_id = b.id)
    then raise exception 'Tu comunidad ha cambiado'; end if;
  if p_candidate = b.admin_id or not exists (
    select 1 from public.rellano_residences where building_id = b.id and user_id = p_candidate
  ) then raise exception 'El candidato debe ser otro miembro de la comunidad'; end if;
  if exists (select 1 from public.rellano_admin_elections where building_id = b.id and status = 'open') then
    raise exception 'Ya existe una votación abierta';
  end if;
  insert into public.rellano_admin_elections (building_id, candidate_id, proposer_id)
    values (b.id, p_candidate, auth.uid()) returning id into election;
  return election;
end;
$$;

create function public.rellano_vote_admin(p_election uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare b public.rellano_buildings; e public.rellano_admin_elections;
begin
  if auth.uid() is null or p_election is null then raise exception 'Solicitud no válida'; end if;
  select building.* into b from public.rellano_buildings building
    join public.rellano_residences r on r.building_id = building.id
    where r.user_id = auth.uid() and building.active for update of building;
  if not found then raise exception 'No perteneces a una comunidad'; end if;
  if not exists (select 1 from public.rellano_residences where user_id = auth.uid() and building_id = b.id)
    then raise exception 'Tu comunidad ha cambiado'; end if;
  select * into e from public.rellano_admin_elections
    where id = p_election and building_id = b.id and status = 'open';
  if not found then raise exception 'Votación no disponible'; end if;
  insert into public.rellano_admin_votes (election_id, voter_id)
    values (e.id, auth.uid()) on conflict do nothing;
  if not exists (
    select 1 from public.rellano_residences r where r.building_id = b.id
      and not exists (select 1 from public.rellano_admin_votes v
        where v.election_id = e.id and v.voter_id = r.user_id)
  ) then
    update public.rellano_buildings set admin_id = e.candidate_id,
      invitation_code = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
      where id = b.id;
    update public.rellano_admin_elections set status = 'elected', completed_at = now() where id = e.id;
  end if;
end;
$$;

create function public.rellano_cancel_admin_election(p_election uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare b public.rellano_buildings;
begin
  if auth.uid() is null or p_election is null then raise exception 'Solicitud no válida'; end if;
  select building.* into b from public.rellano_buildings building
    join public.rellano_residences r on r.building_id = building.id
    where r.user_id = auth.uid() and building.active for update of building;
  if not found then raise exception 'No perteneces a una comunidad'; end if;
  if not exists (select 1 from public.rellano_residences where user_id = auth.uid() and building_id = b.id)
    then raise exception 'Tu comunidad ha cambiado'; end if;
  update public.rellano_admin_elections set status = 'cancelled', completed_at = now()
    where id = p_election and building_id = b.id and status = 'open'
      and (proposer_id = auth.uid() or b.admin_id = auth.uid());
  if not found then raise exception 'No puedes cancelar esta votación'; end if;
end;
$$;

create function public.rellano_admin_election_status()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare building uuid; result jsonb;
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  select building_id into building from public.rellano_residences where user_id = auth.uid();
  if building is null then return null; end if;
  select pg_catalog.jsonb_build_object(
    'members', (select coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('id', r.user_id, 'name', coalesce(p.display_name, 'Vecino')) order by p.display_name), '[]'::jsonb)
      from public.rellano_residences r left join public.rellano_profiles p on p.id = r.user_id where r.building_id = building),
    'election', (select pg_catalog.jsonb_build_object(
      'id', e.id, 'candidate_id', e.candidate_id, 'proposer_id', e.proposer_id,
      'votes', (select count(*) from public.rellano_admin_votes v where v.election_id = e.id),
      'voted', exists (select 1 from public.rellano_admin_votes v where v.election_id = e.id and v.voter_id = auth.uid())
    ) from public.rellano_admin_elections e where e.building_id = building and e.status = 'open')
  ) into result;
  return result;
end;
$$;

revoke all on function public.rellano_address_key(text) from public, anon, authenticated;
revoke all on function public.rellano_cancel_election_on_membership_change() from public, anon, authenticated;
revoke all on function public.rellano_find_building(text,text,text,text) from public, anon;
revoke all on function public.rellano_set_residence(text,text,text,text,text,text) from public, anon;
revoke all on function public.rellano_leave_residence() from public, anon;
revoke all on function public.rellano_my_residence() from public, anon;
revoke all on function public.rellano_start_admin_election(uuid) from public, anon;
revoke all on function public.rellano_vote_admin(uuid) from public, anon;
revoke all on function public.rellano_cancel_admin_election(uuid) from public, anon;
revoke all on function public.rellano_admin_election_status() from public, anon;
grant execute on function public.rellano_find_building(text,text,text,text) to authenticated;
grant execute on function public.rellano_set_residence(text,text,text,text,text,text) to authenticated;
grant execute on function public.rellano_leave_residence() to authenticated;
grant execute on function public.rellano_my_residence() to authenticated;
grant execute on function public.rellano_start_admin_election(uuid) to authenticated;
grant execute on function public.rellano_vote_admin(uuid) to authenticated;
grant execute on function public.rellano_cancel_admin_election(uuid) to authenticated;
grant execute on function public.rellano_admin_election_status() to authenticated;
notify pgrst, 'reload schema';
commit;
