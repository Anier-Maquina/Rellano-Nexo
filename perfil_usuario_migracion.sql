-- Ejecutar una vez después de comunidad_supabase.sql.
-- Perfil persistente: el nombre y la foto que edita el usuario se guardan y se conservan al volver a iniciar sesión.
-- La foto va a un bucket público (cada usuario solo escribe en su carpeta) y el perfil guarda su ruta.
begin;

alter table public.rellano_profiles
  add column avatar_path text check (avatar_path is null or (char_length(avatar_path) <= 200 and split_part(avatar_path, '/', 1) = id::text));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rellano-avatars', 'rellano-avatars', true, 1048576, array['image/jpeg', 'image/png', 'image/webp']);

create policy "rellano_avatars_insert_owner" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'rellano-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "rellano_avatars_delete_owner" on storage.objects
  for delete to authenticated using (
    bucket_id = 'rellano-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Crea el perfil la primera vez; después ya no pisa el nombre que el usuario guardó (solo actualiza el portal).
create or replace function public.rellano_upsert_profile(p_name text, p_portal text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  insert into public.rellano_profiles (id, display_name, portal)
  values (auth.uid(), left(coalesce(nullif(btrim(p_name), ''), 'Vecino'), 80), left(coalesce(p_portal, ''), 80))
  on conflict (id) do update set portal = excluded.portal, updated_at = now();
end;
$$;

create function public.rellano_get_my_profile()
returns table (display_name text, avatar_path text)
language sql stable security definer set search_path = ''
as $$
  select p.display_name, p.avatar_path from public.rellano_profiles p where p.id = auth.uid();
$$;

-- Guarda el nombre y, si se indica, la foto (ruta dentro de la carpeta del propio usuario). Con p_avatar_path nulo conserva la foto.
create function public.rellano_save_profile(p_name text, p_avatar_path text)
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
  insert into public.rellano_profiles (id, display_name, avatar_path)
  values (auth.uid(), btrim(p_name), p_avatar_path)
  on conflict (id) do update
    set display_name = excluded.display_name,
        avatar_path = coalesce(excluded.avatar_path, public.rellano_profiles.avatar_path),
        updated_at = now();
end;
$$;

revoke all on function public.rellano_get_my_profile() from public, anon;
revoke all on function public.rellano_save_profile(text, text) from public, anon;
grant execute on function public.rellano_get_my_profile() to authenticated;
grant execute on function public.rellano_save_profile(text, text) to authenticated;

commit;
