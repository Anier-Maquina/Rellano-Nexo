-- Ejecutar una vez después de grupos_interes_supabase.sql.
-- Añade la foto opcional del grupo: miniatura JPEG cuadrada codificada como data URL.
begin;

alter table public.rellano_interest_groups
  add column if not exists photo text
  check (photo is null or (photo like 'data:image/jpeg;base64,%' and char_length(photo) <= 60000));

drop function if exists public.rellano_create_interest_group(text, text);

create function public.rellano_create_interest_group(p_name text, p_description text, p_photo text default null)
returns public.rellano_interest_groups language plpgsql security definer set search_path = ''
as $$
declare result public.rellano_interest_groups;
begin
  if auth.uid() is null or p_name is null or char_length(btrim(p_name)) not between 1 and 60
    or p_description is null or char_length(btrim(p_description)) not between 1 and 500
    or (p_photo is not null and (p_photo not like 'data:image/jpeg;base64,%' or char_length(p_photo) > 60000)) then
    raise exception 'Datos del grupo no válidos';
  end if;
  insert into public.rellano_interest_groups (owner_id, name, description, photo)
  values (auth.uid(), btrim(p_name), btrim(p_description), p_photo) returning * into result;
  insert into public.rellano_interest_members (group_id, user_id, status)
  values (result.id, auth.uid(), 'accepted');
  return result;
end;
$$;

revoke all on function public.rellano_create_interest_group(text, text, text) from public, anon;
grant execute on function public.rellano_create_interest_group(text, text, text) to authenticated;

commit;
