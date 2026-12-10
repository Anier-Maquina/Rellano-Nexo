-- Ejecutar una vez después de comunidad_supabase.sql.
begin;

create table public.rellano_interest_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.rellano_profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null check (char_length(btrim(description)) between 1 and 500),
  created_at timestamptz not null default now()
);
alter table public.rellano_interest_groups enable row level security;
revoke all on public.rellano_interest_groups from public, anon, authenticated;
grant select on public.rellano_interest_groups to authenticated;
create policy "interest_groups_read" on public.rellano_interest_groups
  for select to authenticated using (true);

create table public.rellano_interest_members (
  group_id uuid not null references public.rellano_interest_groups(id) on delete cascade,
  user_id uuid not null references public.rellano_profiles(id) on delete cascade,
  status text not null check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.rellano_interest_members enable row level security;
revoke all on public.rellano_interest_members from public, anon, authenticated;
grant select on public.rellano_interest_members to authenticated;
create policy "interest_members_read" on public.rellano_interest_members
  for select to authenticated using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.rellano_interest_groups g
      where g.id = group_id and g.owner_id = (select auth.uid())
    )
  );

create function public.rellano_create_interest_group(p_name text, p_description text)
returns public.rellano_interest_groups language plpgsql security definer set search_path = ''
as $$
declare result public.rellano_interest_groups;
begin
  if auth.uid() is null or p_name is null or char_length(btrim(p_name)) not between 1 and 60
    or p_description is null or char_length(btrim(p_description)) not between 1 and 500 then
    raise exception 'Datos del grupo no válidos';
  end if;
  insert into public.rellano_interest_groups (owner_id, name, description)
  values (auth.uid(), btrim(p_name), btrim(p_description)) returning * into result;
  insert into public.rellano_interest_members (group_id, user_id, status)
  values (result.id, auth.uid(), 'accepted');
  return result;
end;
$$;

create function public.rellano_request_interest_group(p_group uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or p_group is null then raise exception 'Solicitud no válida'; end if;
  if not exists (select 1 from public.rellano_interest_groups where id = p_group) then
    raise exception 'Grupo no encontrado';
  end if;
  insert into public.rellano_interest_members (group_id, user_id, status)
  values (p_group, auth.uid(), 'pending') on conflict (group_id, user_id) do nothing;
end;
$$;

create function public.rellano_leave_interest_group(p_group uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or p_group is null then raise exception 'Solicitud no válida'; end if;
  if exists (select 1 from public.rellano_interest_groups where id = p_group and owner_id = auth.uid()) then
    raise exception 'El administrador no puede abandonar su grupo';
  end if;
  delete from public.rellano_interest_members where group_id = p_group and user_id = auth.uid();
  if not found then raise exception 'Solicitud o membresía no encontrada'; end if;
end;
$$;

create function public.rellano_respond_interest_group(p_group uuid, p_user uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or p_group is null or p_user is null or p_accept is null
    or not exists (select 1 from public.rellano_interest_groups where id = p_group and owner_id = auth.uid()) then
    raise exception 'No tienes permiso para gestionar esta solicitud';
  end if;
  if p_accept then
    update public.rellano_interest_members set status = 'accepted'
    where group_id = p_group and user_id = p_user and status = 'pending';
  else
    delete from public.rellano_interest_members
    where group_id = p_group and user_id = p_user and status = 'pending';
  end if;
  if not found then raise exception 'Solicitud no encontrada'; end if;
end;
$$;

revoke all on function public.rellano_create_interest_group(text, text) from public, anon;
revoke all on function public.rellano_request_interest_group(uuid) from public, anon;
revoke all on function public.rellano_leave_interest_group(uuid) from public, anon;
revoke all on function public.rellano_respond_interest_group(uuid, uuid, boolean) from public, anon;
grant execute on function public.rellano_create_interest_group(text, text) to authenticated;
grant execute on function public.rellano_request_interest_group(uuid) to authenticated;
grant execute on function public.rellano_leave_interest_group(uuid) to authenticated;
grant execute on function public.rellano_respond_interest_group(uuid, uuid, boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
