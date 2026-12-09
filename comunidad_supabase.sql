-- Ejecutar una sola vez en el editor SQL de Supabase, DESPUÉS de trastero_supabase.sql.
-- Añade: perfiles, amistades, mensajería directa, tablón de comunidad,
-- repositorio de documentos y mejoras de compraventa del trastero.
begin;

-- ===== Perfiles (los usuarios de auth.users no son consultables desde el cliente) =====
create table public.rellano_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  portal text not null default '' check (char_length(portal) <= 80),
  updated_at timestamptz not null default now()
);
alter table public.rellano_profiles enable row level security;
revoke all on public.rellano_profiles from public, anon, authenticated;
grant select on public.rellano_profiles to authenticated;
create policy "rellano_profiles_read" on public.rellano_profiles
  for select to authenticated using (true);

create function public.rellano_upsert_profile(p_name text, p_portal text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  insert into public.rellano_profiles (id, display_name, portal)
  values (auth.uid(), left(coalesce(nullif(btrim(p_name), ''), 'Vecino'), 80), left(coalesce(p_portal, ''), 80))
  on conflict (id) do update
    set display_name = excluded.display_name, portal = excluded.portal, updated_at = now();
end;
$$;

-- ===== Amistades =====
create table public.rellano_friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.rellano_profiles(id) on delete cascade,
  addressee_id uuid not null references public.rellano_profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester_id <> addressee_id)
);
create unique index rellano_friendships_pair
  on public.rellano_friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
alter table public.rellano_friendships enable row level security;
revoke all on public.rellano_friendships from public, anon, authenticated;
grant select on public.rellano_friendships to authenticated;
create policy "rellano_friendships_read_participants" on public.rellano_friendships
  for select to authenticated using (auth.uid() in (requester_id, addressee_id));

create function public.rellano_request_friend(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare existing public.rellano_friendships;
begin
  if auth.uid() is null or p_user is null or p_user = auth.uid() then raise exception 'Solicitud no válida'; end if;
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

create function public.rellano_respond_friend(p_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or p_accept is null then raise exception 'Solicitud no válida'; end if;
  if p_accept then
    update public.rellano_friendships set status = 'accepted'
    where id = p_id and addressee_id = auth.uid() and status = 'pending';
  else
    delete from public.rellano_friendships
    where id = p_id and addressee_id = auth.uid() and status = 'pending';
  end if;
  if not found then raise exception 'Solicitud no encontrada'; end if;
end;
$$;

create function public.rellano_remove_friend(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  delete from public.rellano_friendships
  where id = p_id and auth.uid() in (requester_id, addressee_id);
end;
$$;

-- ===== Mensajería directa =====
create table public.rellano_messages (
  id bigint generated always as identity primary key,
  sender_id uuid not null references public.rellano_profiles(id) on delete cascade,
  recipient_id uuid not null references public.rellano_profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id)
);
create index rellano_messages_recipient on public.rellano_messages (recipient_id, created_at desc);
create index rellano_messages_sender on public.rellano_messages (sender_id, created_at desc);
alter table public.rellano_messages enable row level security;
revoke all on public.rellano_messages from public, anon, authenticated;
grant select on public.rellano_messages to authenticated;
create policy "rellano_messages_read_participants" on public.rellano_messages
  for select to authenticated using (auth.uid() in (sender_id, recipient_id));

create function public.rellano_send_message(p_recipient uuid, p_body text)
returns public.rellano_messages language plpgsql security definer set search_path = ''
as $$
declare result public.rellano_messages;
begin
  if auth.uid() is null or p_recipient is null or p_recipient = auth.uid()
    or p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then
    raise exception 'Mensaje no válido';
  end if;
  if not exists (select 1 from public.rellano_profiles where id = p_recipient) then
    raise exception 'Destinatario no encontrado';
  end if;
  insert into public.rellano_messages (sender_id, recipient_id, body)
  values (auth.uid(), p_recipient, btrim(p_body)) returning * into result;
  return result;
end;
$$;

create function public.rellano_mark_messages_read(p_sender uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  update public.rellano_messages set read_at = now()
  where recipient_id = auth.uid() and sender_id = p_sender and read_at is null;
end;
$$;

-- ===== Tablón de la comunidad: circulares, incidencias y certificados =====
-- recipient_ids null = visible para todos (solo circulares). Si no, solo lo ven el autor y los elegidos.
create table public.rellano_community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.rellano_profiles(id) on delete cascade,
  author_name text not null,
  kind text not null check (kind in ('circular', 'incident', 'certificate')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  recipient_ids uuid[],
  created_at timestamptz not null default now(),
  check (kind = 'circular' or (recipient_ids is not null and cardinality(recipient_ids) between 1 and 200)),
  check (recipient_ids is null or cardinality(recipient_ids) <= 200)
);
create index rellano_community_posts_created on public.rellano_community_posts (created_at desc);
alter table public.rellano_community_posts enable row level security;
revoke all on public.rellano_community_posts from public, anon, authenticated;
grant select on public.rellano_community_posts to authenticated;
create policy "rellano_community_posts_read" on public.rellano_community_posts
  for select to authenticated using (
    recipient_ids is null or author_id = auth.uid() or auth.uid() = any (recipient_ids)
  );

create function public.rellano_publish_community_post(
  p_kind text, p_title text, p_body text, p_recipient_ids uuid[]
) returns public.rellano_community_posts
language plpgsql security definer set search_path = ''
as $$
declare
  result public.rellano_community_posts;
  recipients uuid[];
  display_name text;
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  if p_kind not in ('circular', 'incident', 'certificate') or p_kind is null
    or p_title is null or char_length(btrim(p_title)) not between 1 and 120
    or p_body is null or char_length(btrim(p_body)) not between 1 and 3000 then
    raise exception 'Datos no válidos';
  end if;
  if p_recipient_ids is not null and cardinality(p_recipient_ids) > 0 then
    select array_agg(id) into recipients from public.rellano_profiles
    where id = any (p_recipient_ids) and id <> auth.uid();
  end if;
  if p_kind <> 'circular' and (recipients is null or cardinality(recipients) = 0) then
    raise exception 'Elige al menos un destinatario';
  end if;
  select left(profile.display_name, 80) into display_name from public.rellano_profiles profile where profile.id = auth.uid();
  if display_name is null then raise exception 'Perfil no encontrado'; end if;
  insert into public.rellano_community_posts (author_id, author_name, kind, title, body, recipient_ids)
  values (auth.uid(), display_name, p_kind, btrim(p_title), btrim(p_body), recipients)
  returning * into result;
  return result;
end;
$$;

-- ===== Repositorio de documentos (actas y presupuestos) =====
create table public.rellano_community_documents (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.rellano_profiles(id) on delete cascade,
  author_name text not null,
  category text not null check (category in ('acta', 'presupuesto')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  file_path text not null,
  created_at timestamptz not null default now()
);
alter table public.rellano_community_documents enable row level security;
revoke all on public.rellano_community_documents from public, anon, authenticated;
grant select on public.rellano_community_documents to authenticated;
create policy "rellano_community_documents_read" on public.rellano_community_documents
  for select to authenticated using (true);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rellano-community-docs', 'rellano-community-docs', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

create policy "rellano_docs_read_authenticated" on storage.objects
  for select to authenticated using (bucket_id = 'rellano-community-docs');
create policy "rellano_docs_insert_owner" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'rellano-community-docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "rellano_docs_delete_unpublished_owner" on storage.objects
  for delete to authenticated using (
    bucket_id = 'rellano-community-docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (select 1 from public.rellano_community_documents d where d.file_path = name)
  );

create function public.rellano_publish_community_document(p_category text, p_title text, p_file_path text)
returns public.rellano_community_documents
language plpgsql security definer set search_path = ''
as $$
declare
  result public.rellano_community_documents;
  display_name text;
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  if p_category not in ('acta', 'presupuesto') or p_category is null
    or p_title is null or char_length(btrim(p_title)) not between 1 and 120
    or p_file_path is null or split_part(p_file_path, '/', 1) <> auth.uid()::text
    or not exists (select 1 from storage.objects o
      where o.bucket_id = 'rellano-community-docs' and o.name = p_file_path) then
    raise exception 'Documento no válido';
  end if;
  select left(profile.display_name, 80) into display_name from public.rellano_profiles profile where profile.id = auth.uid();
  if display_name is null then raise exception 'Perfil no encontrado'; end if;
  insert into public.rellano_community_documents (author_id, author_name, category, title, file_path)
  values (auth.uid(), display_name, p_category, btrim(p_title), p_file_path)
  returning * into result;
  return result;
end;
$$;

-- ===== Trastero: categoría y estado de venta =====
alter table public.rellano_storage_items
  add column category text not null default 'otros'
    check (category in ('hogar', 'muebles', 'electronica', 'ropa', 'deporte', 'ninos', 'libros', 'otros')),
  add column sale_status text not null default 'available'
    check (sale_status in ('available', 'reserved', 'sold'));

drop function public.rellano_publish_storage_item(text, text, text, integer, text);
create function public.rellano_publish_storage_item(
  p_kind text, p_title text, p_description text, p_price_cents integer, p_image_path text,
  p_category text default 'otros'
) returns public.rellano_storage_items
language plpgsql security definer set search_path = ''
as $$
declare
  result public.rellano_storage_items;
  user_id uuid := auth.uid();
  display_name text;
begin
  if user_id is null then raise exception 'Se requiere una sesión'; end if;
  if p_kind not in ('sale', 'loan') or p_kind is null
    or p_title is null or char_length(btrim(p_title)) not between 1 and 80
    or p_description is null or char_length(p_description) > 1000
    or p_category is null or p_category not in ('hogar', 'muebles', 'electronica', 'ropa', 'deporte', 'ninos', 'libros', 'otros') then
    raise exception 'Datos de publicación no válidos';
  end if;
  if p_kind = 'sale' and (p_price_cents is null or p_price_cents not between 1 and 100000000
    or p_image_path is null or btrim(p_description) = '') then
    raise exception 'La venta requiere descripción, precio e imagen';
  end if;
  if p_kind = 'loan' and p_price_cents is not null then
    raise exception 'Un préstamo no tiene precio';
  end if;
  if p_image_path is not null and (
    split_part(p_image_path, '/', 1) <> user_id::text or
    not exists (select 1 from storage.objects o
      where o.bucket_id = 'rellano-storage-images' and o.name = p_image_path)
  ) then raise exception 'Imagen no válida'; end if;
  display_name := left(coalesce(nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'full_name'), ''), 'Vecino'), 80);
  insert into public.rellano_storage_items (owner_id, owner_name, kind, title, description, price_cents, image_path, category)
  values (user_id, display_name, p_kind, btrim(p_title), btrim(p_description), p_price_cents, p_image_path, p_category)
  returning * into result;
  return result;
end;
$$;

create function public.rellano_set_sale_status(p_id uuid, p_status text)
returns public.rellano_storage_items
language plpgsql security definer set search_path = ''
as $$
declare result public.rellano_storage_items;
begin
  if auth.uid() is null or p_status is null or p_status not in ('available', 'reserved', 'sold') then
    raise exception 'Solicitud no válida';
  end if;
  update public.rellano_storage_items set sale_status = p_status
  where id = p_id and owner_id = auth.uid() and kind = 'sale'
  returning * into result;
  if not found then raise exception 'Venta no encontrada o sin permiso'; end if;
  return result;
end;
$$;

-- ===== Permisos de ejecución =====
revoke all on function public.rellano_upsert_profile(text, text) from public, anon;
revoke all on function public.rellano_request_friend(uuid) from public, anon;
revoke all on function public.rellano_respond_friend(uuid, boolean) from public, anon;
revoke all on function public.rellano_remove_friend(uuid) from public, anon;
revoke all on function public.rellano_send_message(uuid, text) from public, anon;
revoke all on function public.rellano_mark_messages_read(uuid) from public, anon;
revoke all on function public.rellano_publish_community_post(text, text, text, uuid[]) from public, anon;
revoke all on function public.rellano_publish_community_document(text, text, text) from public, anon;
revoke all on function public.rellano_publish_storage_item(text, text, text, integer, text, text) from public, anon;
revoke all on function public.rellano_set_sale_status(uuid, text) from public, anon;
grant execute on function public.rellano_upsert_profile(text, text) to authenticated;
grant execute on function public.rellano_request_friend(uuid) to authenticated;
grant execute on function public.rellano_respond_friend(uuid, boolean) to authenticated;
grant execute on function public.rellano_remove_friend(uuid) to authenticated;
grant execute on function public.rellano_send_message(uuid, text) to authenticated;
grant execute on function public.rellano_mark_messages_read(uuid) to authenticated;
grant execute on function public.rellano_publish_community_post(text, text, text, uuid[]) to authenticated;
grant execute on function public.rellano_publish_community_document(text, text, text) to authenticated;
grant execute on function public.rellano_publish_storage_item(text, text, text, integer, text, text) to authenticated;
grant execute on function public.rellano_set_sale_status(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
