-- Ejecutar después de comunidades_vecinales_supabase.sql y feed_dual_supabase.sql.
-- Añade solicitudes de acceso, códigos individuales y sucesión por inactividad.
begin;

alter table public.rellano_buildings
  add column admin_last_activity_at timestamptz not null default now();

update public.rellano_admin_elections
  set status = 'cancelled', completed_at = now()
  where status = 'open';

create table public.rellano_residence_invites (
  building_id uuid not null references public.rellano_buildings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  invitation_code text not null unique,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (building_id, user_id)
);

create table public.rellano_residence_requests (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.rellano_buildings(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  street text not null,
  city text not null,
  postal_code text not null,
  country text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create unique index rellano_one_pending_residence_request
  on public.rellano_residence_requests (requester_id) where status = 'pending';
create index rellano_residence_requests_building
  on public.rellano_residence_requests (building_id, created_at) where status = 'pending';

alter table public.rellano_residence_invites enable row level security;
alter table public.rellano_residence_requests enable row level security;
revoke all on public.rellano_residence_invites, public.rellano_residence_requests from public, anon, authenticated;

insert into public.rellano_residence_invites (building_id, user_id, invitation_code, active)
select r.building_id, r.user_id,
  case when b.admin_id = r.user_id then b.invitation_code
    else replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') end,
  b.admin_id = r.user_id
from public.rellano_residences r
join public.rellano_buildings b on b.id = r.building_id
on conflict (building_id, user_id) do nothing;

create function public.rellano_sync_residence_invite()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare target uuid; resident uuid; active_admin uuid; code text;
begin
  if tg_op = 'DELETE' then
    delete from public.rellano_residence_invites where building_id = old.building_id and user_id = old.user_id;
    return old;
  end if;
  target := new.building_id;
  resident := new.user_id;
  select admin_id, invitation_code into active_admin, code
    from public.rellano_buildings where id = target and active;
  if not found then raise exception 'La comunidad ya no está disponible. Vuelve a intentarlo'; end if;
  insert into public.rellano_residence_invites (building_id, user_id, invitation_code, active)
    values (target, resident,
      case when active_admin = resident then code
        else replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') end,
      active_admin = resident)
  on conflict (building_id, user_id) do update
    set active = excluded.active,
        invitation_code = case when excluded.active then excluded.invitation_code
          else public.rellano_residence_invites.invitation_code end;
  return new;
end;
$$;
create trigger rellano_residence_invite_sync
  after insert or delete on public.rellano_residences
  for each row execute function public.rellano_sync_residence_invite();

create function public.rellano_touch_admin_community_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare actor uuid; target uuid; payload jsonb;
begin
  payload := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  actor := (payload->>'author_id')::uuid;
  if tg_table_name = 'rellano_feed_posts' then
    if payload->>'visibility' <> 'community' then
      if tg_op = 'DELETE' then return old; end if;
      return new;
    end if;
    target := nullif(payload->>'community_id', '')::uuid;
  end if;
  update public.rellano_buildings b set admin_last_activity_at = now()
    where b.active and b.admin_id = actor and (target is null or b.id = target);
  update public.rellano_admin_elections e set status = 'cancelled', completed_at = now()
    from public.rellano_buildings b
    where e.building_id = b.id and b.admin_id = actor and b.active and e.status = 'open';
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

do $$
begin
  if pg_catalog.to_regclass('public.rellano_community_posts') is not null then
    execute 'create trigger rellano_posts_touch_admin_activity after insert or update or delete on public.rellano_community_posts for each row execute function public.rellano_touch_admin_community_activity()';
  end if;
  if pg_catalog.to_regclass('public.rellano_community_documents') is not null then
    execute 'create trigger rellano_documents_touch_admin_activity after insert or update or delete on public.rellano_community_documents for each row execute function public.rellano_touch_admin_community_activity()';
  end if;
  if pg_catalog.to_regclass('public.rellano_feed_posts') is not null then
    execute 'create trigger rellano_feed_touch_admin_activity after insert or update or delete on public.rellano_feed_posts for each row execute function public.rellano_touch_admin_community_activity()';
  end if;
end;
$$;

create or replace function public.rellano_set_residence(
  p_street text, p_city text, p_postal text, p_country text, p_action text, p_invitation text
) returns void language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); old_id uuid; target_id uuid;
  key_street text; key_city text; key_postal text; key_country text;
begin
  if uid is null then raise exception 'Se requiere una sesión'; end if;
  perform public.rellano_find_building(p_street, p_city, p_postal, p_country);
  if p_action not in ('create', 'join') or p_action is null then raise exception 'Acción no válida'; end if;
  key_street := public.rellano_address_key(p_street);
  key_city := public.rellano_address_key(p_city);
  key_postal := public.rellano_address_key(p_postal);
  key_country := public.rellano_address_key(p_country);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('residence:' || uid::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    pg_catalog.jsonb_build_array(key_street, key_city, key_postal, key_country)::text, 0));
  select building_id into old_id from public.rellano_residences where user_id = uid;
  select id into target_id from public.rellano_buildings
    where active and street_key = key_street and city_key = key_city
      and postal_key = key_postal and country_key = key_country;
  perform 1 from public.rellano_buildings where id in (old_id, target_id) order by id for update;
  if target_id is not null then
    if old_id = target_id then
      update public.rellano_residences set street = btrim(p_street), city = btrim(p_city),
        postal_code = btrim(p_postal), country = btrim(p_country) where user_id = uid;
      return;
    end if;
    raise exception 'El administrador debe aceptar tu solicitud antes de entrar';
  end if;
  if p_action <> 'create' then raise exception 'No existe una comunidad para esta dirección'; end if;
  if old_id is not null then
    if exists (select 1 from public.rellano_buildings where id = old_id and admin_id = uid and active)
      and exists (select 1 from public.rellano_residences where building_id = old_id and user_id <> uid) then
      raise exception 'Debes transferir la administración antes de cambiar de comunidad';
    end if;
    if exists (select 1 from public.rellano_buildings where id = old_id and admin_id = uid and active) then
      update public.rellano_buildings set active = false, admin_id = null where id = old_id;
    end if;
    delete from public.rellano_residences where user_id = uid;
  end if;
  insert into public.rellano_buildings (street_key, city_key, postal_key, country_key, invitation_code, admin_id)
    values (key_street, key_city, key_postal, key_country,
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), uid)
    returning id into target_id;
  insert into public.rellano_residences (user_id, building_id, street, city, postal_code, country)
    values (uid, target_id, btrim(p_street), btrim(p_city), btrim(p_postal), btrim(p_country));
end;
$$;

create or replace function public.rellano_request_residence(
  p_street text, p_city text, p_postal text, p_country text, p_invitation text
) returns text language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); target uuid; existing uuid; code text;
begin
  if uid is null then raise exception 'Se requiere una sesión'; end if;
  perform public.rellano_find_building(p_street, p_city, p_postal, p_country);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('residence:' || uid::text, 0));
  select id into target from public.rellano_buildings
    where active and street_key = public.rellano_address_key(p_street)
      and city_key = public.rellano_address_key(p_city)
      and postal_key = public.rellano_address_key(p_postal)
      and country_key = public.rellano_address_key(p_country)
    for update;
  if target is null then raise exception 'No existe una comunidad para esta dirección'; end if;
  select building_id into existing from public.rellano_residences where user_id = uid;
  if existing = target then return 'already_member'; end if;
  select invitation_code into code from public.rellano_buildings where id = target and active;
  if p_invitation is null or p_invitation <> code then raise exception 'Código de invitación incorrecto'; end if;
  if exists (select 1 from public.rellano_residence_requests where requester_id = uid and status = 'pending') then
    raise exception 'La solicitud de acceso ya está pendiente';
  end if;
  insert into public.rellano_residence_requests (building_id, requester_id, street, city, postal_code, country)
    values (target, uid, btrim(p_street), btrim(p_city), btrim(p_postal), btrim(p_country));
  return 'pending';
end;
$$;

create function public.rellano_my_residence_request()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select pg_catalog.jsonb_build_object('status', r.status)
  from public.rellano_residence_requests r
  where r.requester_id = auth.uid()
  order by r.created_at desc limit 1
$$;

create function public.rellano_respond_residence_request(p_request uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare request public.rellano_residence_requests; target public.rellano_buildings;
  old_id uuid; uid uuid := auth.uid();
begin
  if uid is null or p_request is null or p_accept is null then raise exception 'Solicitud no válida'; end if;
  select * into request from public.rellano_residence_requests
    where id = p_request and status = 'pending' for update;
  if not found then raise exception 'Solicitud de acceso no disponible'; end if;
  select * into target from public.rellano_buildings where id = request.building_id and active for update;
  if not found or target.admin_id <> uid then raise exception 'No puedes aceptar esta solicitud'; end if;
  if not p_accept then
    update public.rellano_residence_requests set status = 'declined', completed_at = now() where id = request.id;
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('residence:' || request.requester_id::text, 0));
  select building_id into old_id from public.rellano_residences where user_id = request.requester_id;
  perform 1 from public.rellano_buildings
    where id in (old_id, target.id) order by id for update;
  if old_id is not null and old_id <> target.id then
    if exists (select 1 from public.rellano_buildings where id = old_id and admin_id = request.requester_id and active)
      and exists (select 1 from public.rellano_residences where building_id = old_id and user_id <> request.requester_id) then
      raise exception 'Debes transferir la administración antes de cambiar de comunidad';
    end if;
    if exists (select 1 from public.rellano_buildings where id = old_id and admin_id = request.requester_id and active) then
      update public.rellano_buildings set active = false, admin_id = null where id = old_id;
    end if;
    delete from public.rellano_residences where user_id = request.requester_id;
  end if;
  if not exists (select 1 from public.rellano_residences where user_id = request.requester_id and building_id = target.id) then
    insert into public.rellano_residences (user_id, building_id, street, city, postal_code, country)
      values (request.requester_id, target.id, request.street, request.city, request.postal_code, request.country);
  end if;
  update public.rellano_residence_requests set status = 'accepted', completed_at = now() where id = request.id;
end;
$$;

create or replace function public.rellano_my_residence()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  select pg_catalog.jsonb_build_object(
    'street', r.street, 'city', r.city, 'postal_code', r.postal_code, 'country', r.country,
    'building_id', b.id, 'admin_id', b.admin_id,
    'invitation_code', case when i.active then i.invitation_code else null end
  ) into result
  from public.rellano_residences r
  join public.rellano_buildings b on b.id = r.building_id and b.active
  left join public.rellano_residence_invites i on i.building_id = b.id and i.user_id = auth.uid()
  where r.user_id = auth.uid();
  return result;
end;
$$;

create or replace function public.rellano_start_admin_election(p_candidate uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare b public.rellano_buildings; election uuid;
begin
  if auth.uid() is null or p_candidate is null then raise exception 'Solicitud no válida'; end if;
  select building.* into b from public.rellano_buildings building
    join public.rellano_residences r on r.building_id = building.id
    where r.user_id = auth.uid() and building.active for update of building;
  if not found then raise exception 'No perteneces a una comunidad'; end if;
  if now() < b.admin_last_activity_at + interval '30 days' then raise exception 'La administración sigue activa'; end if;
  if p_candidate = b.admin_id or not exists (
    select 1 from public.rellano_residences where building_id = b.id and user_id = p_candidate
  ) then raise exception 'El candidato debe ser otro miembro de la comunidad'; end if;
  insert into public.rellano_admin_elections (building_id, candidate_id, proposer_id)
    values (b.id, null, null)
  on conflict (building_id) where status = 'open' do nothing;
  update public.rellano_admin_elections set candidate_id = p_candidate, proposer_id = auth.uid()
    where building_id = b.id and status = 'open' and candidate_id is null
    returning id into election;
  if election is null then raise exception 'Ya existe una votación abierta'; end if;
  return election;
end;
$$;

create or replace function public.rellano_vote_admin(p_election uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare b public.rellano_buildings; e public.rellano_admin_elections;
  total_members bigint; yes_votes bigint; next_code text;
begin
  if auth.uid() is null or p_election is null then raise exception 'Solicitud no válida'; end if;
  select building.* into b from public.rellano_buildings building
    join public.rellano_residences r on r.building_id = building.id
    where r.user_id = auth.uid() and building.active for update of building;
  if not found then raise exception 'No perteneces a una comunidad'; end if;
  select * into e from public.rellano_admin_elections
    where id = p_election and building_id = b.id and status = 'open' for update;
  if not found or e.candidate_id is null then raise exception 'Votación no disponible'; end if;
  insert into public.rellano_admin_votes (election_id, voter_id)
    values (e.id, auth.uid()) on conflict do nothing;
  select count(*) into total_members from public.rellano_residences where building_id = b.id;
  select count(*) into yes_votes from public.rellano_admin_votes where election_id = e.id;
  if yes_votes * 10 >= total_members * 9 then
    next_code := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    update public.rellano_buildings set admin_id = e.candidate_id,
      invitation_code = next_code, admin_last_activity_at = now() where id = b.id;
    update public.rellano_residence_invites set active = false where building_id = b.id;
    update public.rellano_residence_invites set invitation_code = next_code, active = true
      where building_id = b.id and user_id = e.candidate_id;
    update public.rellano_admin_elections set status = 'elected', completed_at = now() where id = e.id;
  end if;
end;
$$;

create or replace function public.rellano_admin_election_status()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare building uuid; result jsonb;
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  select building_id into building from public.rellano_residences where user_id = auth.uid();
  if building is null then return null; end if;
  perform 1 from public.rellano_buildings where id = building and active
    and admin_last_activity_at <= now() - interval '30 days' for update;
  if found then
    insert into public.rellano_admin_elections (building_id, candidate_id, proposer_id)
      values (building, null, null)
    on conflict (building_id) where status = 'open' do nothing;
  end if;
  select pg_catalog.jsonb_build_object(
    'members', (select coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('id', r.user_id, 'name', coalesce(p.display_name, 'Vecino')) order by p.display_name), '[]'::jsonb)
      from public.rellano_residences r left join public.rellano_profiles p on p.id = r.user_id where r.building_id = building),
    'requests', (select coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('id', q.id, 'name', coalesce(p.display_name, 'Vecino')) order by q.created_at), '[]'::jsonb)
      from public.rellano_residence_requests q left join public.rellano_profiles p on p.id = q.requester_id
      where q.building_id = building and q.status = 'pending'),
    'election', (select pg_catalog.jsonb_build_object(
      'id', e.id, 'candidate_id', e.candidate_id, 'proposer_id', e.proposer_id,
      'votes', (select count(*) from public.rellano_admin_votes v where v.election_id = e.id),
      'required_votes', (select (count(*) * 9 + 9) / 10 from public.rellano_residences r where r.building_id = building),
      'voted', exists (select 1 from public.rellano_admin_votes v where v.election_id = e.id and v.voter_id = auth.uid())
    ) from public.rellano_admin_elections e where e.building_id = building and e.status = 'open')
  ) into result;
  return result;
end;
$$;

revoke all on function public.rellano_sync_residence_invite() from public, anon, authenticated;
revoke all on function public.rellano_touch_admin_community_activity() from public, anon, authenticated;
revoke all on function public.rellano_set_residence(text,text,text,text,text,text) from public, anon;
revoke all on function public.rellano_request_residence(text,text,text,text,text) from public, anon;
revoke all on function public.rellano_my_residence_request() from public, anon;
revoke all on function public.rellano_respond_residence_request(uuid,boolean) from public, anon;
revoke all on function public.rellano_my_residence() from public, anon;
revoke all on function public.rellano_start_admin_election(uuid) from public, anon;
revoke all on function public.rellano_vote_admin(uuid) from public, anon;
revoke all on function public.rellano_admin_election_status() from public, anon;
grant execute on function public.rellano_request_residence(text,text,text,text,text) to authenticated;
grant execute on function public.rellano_set_residence(text,text,text,text,text,text) to authenticated;
grant execute on function public.rellano_my_residence_request() to authenticated;
grant execute on function public.rellano_respond_residence_request(uuid,boolean) to authenticated;
grant execute on function public.rellano_my_residence() to authenticated;
grant execute on function public.rellano_start_admin_election(uuid) to authenticated;
grant execute on function public.rellano_vote_admin(uuid) to authenticated;
grant execute on function public.rellano_admin_election_status() to authenticated;
notify pgrst, 'reload schema';
commit;
