-- Ejecutar después de comunidad_supabase.sql, comunidad_documentos_migracion.sql y grupos_interes_supabase.sql.
begin;

create table public.rellano_user_blocks (
  blocker_id uuid not null references public.rellano_profiles(id) on delete cascade,
  blocked_id uuid not null references public.rellano_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.rellano_user_blocks enable row level security;
revoke all on public.rellano_user_blocks from public, anon, authenticated;

create table public.rellano_moderation_reports (
  id bigint generated always as identity primary key,
  reporter_id uuid references public.rellano_profiles(id) on delete set null,
  target_type text not null check (target_type in ('profile', 'group', 'post', 'document', 'storage_item')),
  target_id uuid not null,
  target_owner_id uuid references public.rellano_profiles(id) on delete set null,
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  evidence jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now()
);
alter table public.rellano_moderation_reports enable row level security;
revoke all on public.rellano_moderation_reports from public, anon, authenticated;

create function public.rellano_are_blocked(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.uid() in (p_a, p_b), false) and exists (
    select 1 from public.rellano_user_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

create function public.rellano_group_unblocked(p_group uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.rellano_interest_groups g
    where g.id = p_group and not public.rellano_are_blocked(auth.uid(), g.owner_id)
  );
$$;

create function public.rellano_block_user(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or p_user is null or p_user = auth.uid()
    or not exists (select 1 from public.rellano_profiles where id = p_user) then
    raise exception 'Usuario no válido';
  end if;
  insert into public.rellano_user_blocks (blocker_id, blocked_id)
  values (auth.uid(), p_user) on conflict do nothing;
end;
$$;

create function public.rellano_unblock_user(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or p_user is null then raise exception 'Usuario no válido'; end if;
  delete from public.rellano_user_blocks where blocker_id = auth.uid() and blocked_id = p_user;
  if not found then raise exception 'Bloqueo no encontrado'; end if;
end;
$$;

create function public.rellano_block_relations()
returns table (user_id uuid, blocked_by_me boolean, display_name text)
language sql stable security definer set search_path = ''
as $$
  select related.id,
    exists (select 1 from public.rellano_user_blocks b where b.blocker_id = auth.uid() and b.blocked_id = related.id),
    case when exists (select 1 from public.rellano_user_blocks b where b.blocker_id = auth.uid() and b.blocked_id = related.id)
      then related.display_name else null end
  from public.rellano_profiles related
  where auth.uid() is not null and related.id <> auth.uid()
    and exists (select 1 from public.rellano_user_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = related.id)
         or (b.blocked_id = auth.uid() and b.blocker_id = related.id));
$$;

create or replace function public.rellano_request_friend(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare existing public.rellano_friendships;
begin
  if auth.uid() is null or p_user is null or p_user = auth.uid() then raise exception 'Solicitud no válida'; end if;
  if public.rellano_are_blocked(auth.uid(), p_user) then raise exception 'Interacción no disponible'; end if;
  if not exists (select 1 from public.rellano_profiles where id = p_user) then raise exception 'Vecino no encontrado'; end if;
  select * into existing from public.rellano_friendships
  where least(requester_id, addressee_id) = least(auth.uid(), p_user)
    and greatest(requester_id, addressee_id) = greatest(auth.uid(), p_user);
  if found then
    if existing.status = 'pending' and existing.addressee_id = auth.uid() then
      update public.rellano_friendships set status = 'accepted' where id = existing.id;
    end if;
    return;
  end if;
  insert into public.rellano_friendships (requester_id, addressee_id) values (auth.uid(), p_user);
end;
$$;

create policy "profiles_unblocked" on public.rellano_profiles as restrictive for select to authenticated
  using (not public.rellano_are_blocked((select auth.uid()), id));
create policy "friendships_unblocked" on public.rellano_friendships as restrictive for select to authenticated
  using (not public.rellano_are_blocked(requester_id, addressee_id));
create policy "messages_unblocked" on public.rellano_messages as restrictive for select to authenticated
  using (not public.rellano_are_blocked(sender_id, recipient_id));
create policy "posts_unblocked" on public.rellano_community_posts as restrictive for select to authenticated
  using (not public.rellano_are_blocked((select auth.uid()), author_id));
create policy "documents_unblocked" on public.rellano_community_documents as restrictive for select to authenticated
  using (not public.rellano_are_blocked((select auth.uid()), author_id));
create policy "interest_groups_unblocked" on public.rellano_interest_groups as restrictive for select to authenticated
  using (not public.rellano_are_blocked((select auth.uid()), owner_id));
create policy "interest_members_unblocked" on public.rellano_interest_members as restrictive for select to authenticated
  using (public.rellano_group_unblocked(group_id) and not public.rellano_are_blocked((select auth.uid()), user_id));
create policy "storage_items_unblocked" on public.rellano_storage_items as restrictive for select to authenticated
  using (not public.rellano_are_blocked((select auth.uid()), owner_id));

create policy "community_files_unblocked" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'rellano-community-docs'
    or (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.rellano_community_documents d where d.file_path = name));
create policy "storage_images_unblocked" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'rellano-storage-images'
    or (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.rellano_storage_items i where i.image_path = name));

-- La publicidad es opcional; si está instalada, también se ocultan los anuncios del usuario bloqueado.
do $$
begin
  if to_regclass('public.rellano_ads') is not null then
    execute 'create policy "ads_unblocked" on public.rellano_ads as restrictive for select to authenticated
      using (not public.rellano_are_blocked((select auth.uid()), owner_id))';
  end if;
end;
$$;

create function public.rellano_guard_pair_interaction()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare other_user uuid;
begin
  if tg_table_name = 'rellano_messages' then
    if public.rellano_are_blocked(new.sender_id, new.recipient_id) then raise exception 'Interacción no disponible'; end if;
  elsif tg_table_name = 'rellano_friendships' then
    if public.rellano_are_blocked(new.requester_id, new.addressee_id) then raise exception 'Interacción no disponible'; end if;
  elsif tg_table_name = 'rellano_interest_members' then
    select owner_id into other_user from public.rellano_interest_groups where id = new.group_id;
    if public.rellano_are_blocked(other_user, new.user_id) then raise exception 'Interacción no disponible'; end if;
  end if;
  return new;
end;
$$;

create trigger rellano_guard_message before insert on public.rellano_messages
  for each row execute function public.rellano_guard_pair_interaction();
create trigger rellano_guard_friendship before insert or update on public.rellano_friendships
  for each row execute function public.rellano_guard_pair_interaction();
create trigger rellano_guard_group_member before insert or update on public.rellano_interest_members
  for each row execute function public.rellano_guard_pair_interaction();

create function public.rellano_guard_community_recipients()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare recipient uuid;
begin
  if new.recipient_ids is not null then
    foreach recipient in array new.recipient_ids loop
      if public.rellano_are_blocked(new.author_id, recipient) then raise exception 'Interacción no disponible'; end if;
    end loop;
  end if;
  return new;
end;
$$;
create trigger rellano_guard_post_recipients before insert or update of recipient_ids on public.rellano_community_posts
  for each row execute function public.rellano_guard_community_recipients();
create trigger rellano_guard_document_recipients before insert or update of recipient_ids on public.rellano_community_documents
  for each row execute function public.rellano_guard_community_recipients();

create function public.rellano_report_content(p_type text, p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare owner_id uuid; snapshot jsonb;
begin
  if auth.uid() is null or p_id is null or p_type is null or p_reason is null
    or char_length(btrim(p_reason)) not between 1 and 1000 then
    raise exception 'Denuncia no válida';
  end if;
  if p_type = 'profile' then
    select p.id, jsonb_build_object('name', p.display_name) into owner_id, snapshot
    from public.rellano_profiles p where p.id = p_id;
  elsif p_type = 'group' then
    select g.owner_id, jsonb_build_object('name', g.name, 'description', g.description) into owner_id, snapshot
    from public.rellano_interest_groups g where g.id = p_id;
  elsif p_type = 'post' then
    select p.author_id, jsonb_build_object('title', p.title, 'body', p.body, 'kind', p.kind) into owner_id, snapshot
    from public.rellano_community_posts p where p.id = p_id
      and (p.recipient_ids is null or p.author_id = auth.uid() or auth.uid() = any (p.recipient_ids));
  elsif p_type = 'document' then
    select d.author_id, jsonb_build_object('title', d.title, 'category', d.category) into owner_id, snapshot
    from public.rellano_community_documents d where d.id = p_id
      and ((d.listed and d.recipient_ids is null) or d.author_id = auth.uid() or auth.uid() = any (d.recipient_ids));
  elsif p_type = 'storage_item' then
    select i.owner_id, jsonb_build_object('title', i.title, 'description', i.description, 'kind', i.kind) into owner_id, snapshot
    from public.rellano_storage_items i where i.id = p_id;
  else
    raise exception 'Tipo de denuncia no válido';
  end if;
  if owner_id is null or owner_id = auth.uid() or public.rellano_are_blocked(auth.uid(), owner_id) then
    raise exception 'Contenido no disponible';
  end if;
  insert into public.rellano_moderation_reports (reporter_id, target_type, target_id, target_owner_id, reason, evidence)
  values (auth.uid(), p_type, p_id, owner_id, btrim(p_reason), snapshot);
end;
$$;

revoke all on function public.rellano_are_blocked(uuid, uuid) from public, anon;
revoke all on function public.rellano_group_unblocked(uuid) from public, anon;
revoke all on function public.rellano_block_user(uuid) from public, anon;
revoke all on function public.rellano_unblock_user(uuid) from public, anon;
revoke all on function public.rellano_block_relations() from public, anon;
revoke all on function public.rellano_report_content(text, uuid, text) from public, anon;
revoke all on function public.rellano_guard_pair_interaction() from public, anon, authenticated;
revoke all on function public.rellano_guard_community_recipients() from public, anon, authenticated;
grant execute on function public.rellano_are_blocked(uuid, uuid) to authenticated;
grant execute on function public.rellano_group_unblocked(uuid) to authenticated;
grant execute on function public.rellano_block_user(uuid) to authenticated;
grant execute on function public.rellano_unblock_user(uuid) to authenticated;
grant execute on function public.rellano_block_relations() to authenticated;
grant execute on function public.rellano_report_content(text, uuid, text) to authenticated;
notify pgrst, 'reload schema';
commit;
