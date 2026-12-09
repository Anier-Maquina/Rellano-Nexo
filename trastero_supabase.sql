-- Ejecutar una sola vez en el editor SQL del proyecto Supabase.
begin;

create table public.rellano_storage_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_name text not null,
  kind text not null check (kind in ('sale', 'loan')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null check (char_length(description) <= 1000),
  price_cents integer,
  image_path text,
  available boolean not null default true,
  created_at timestamptz not null default now(),
  check ((kind = 'sale' and price_cents between 1 and 100000000 and image_path is not null)
    or (kind = 'loan' and price_cents is null))
);

alter table public.rellano_storage_items enable row level security;
revoke all on public.rellano_storage_items from public, anon, authenticated;
grant select on public.rellano_storage_items to authenticated;
create policy "rellano_storage_read_authenticated" on public.rellano_storage_items
  for select to authenticated using (true);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rellano-storage-images', 'rellano-storage-images', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']);

create policy "rellano_storage_images_read_authenticated" on storage.objects
  for select to authenticated using (bucket_id = 'rellano-storage-images');
create policy "rellano_storage_images_insert_owner" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'rellano-storage-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "rellano_storage_images_delete_owner" on storage.objects
  for delete to authenticated using (
    bucket_id = 'rellano-storage-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (
      select 1 from public.rellano_storage_items item where item.image_path = name
    )
  );

create function public.rellano_publish_storage_item(
  p_kind text, p_title text, p_description text, p_price_cents integer, p_image_path text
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
    or p_description is null or char_length(p_description) > 1000 then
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
  insert into public.rellano_storage_items (owner_id, owner_name, kind, title, description, price_cents, image_path)
  values (user_id, display_name, p_kind, btrim(p_title), btrim(p_description), p_price_cents, p_image_path)
  returning * into result;
  return result;
end;
$$;

create function public.rellano_set_loan_availability(p_id uuid, p_available boolean)
returns public.rellano_storage_items
language plpgsql security definer set search_path = ''
as $$
declare result public.rellano_storage_items;
begin
  if auth.uid() is null or p_available is null then raise exception 'Solicitud no válida'; end if;
  update public.rellano_storage_items
  set available = p_available
  where id = p_id and owner_id = auth.uid() and kind = 'loan'
  returning * into result;
  if not found then raise exception 'Préstamo no encontrado o sin permiso'; end if;
  return result;
end;
$$;

revoke all on function public.rellano_publish_storage_item(text, text, text, integer, text) from public, anon;
revoke all on function public.rellano_set_loan_availability(uuid, boolean) from public, anon;
grant execute on function public.rellano_publish_storage_item(text, text, text, integer, text) to authenticated;
grant execute on function public.rellano_set_loan_availability(uuid, boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
