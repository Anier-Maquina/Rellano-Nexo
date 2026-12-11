-- Ejecutar una vez después de comunidad_supabase.sql, comunidad_documentos_migracion.sql y moderacion_supabase.sql.
-- Adjuntos efímeros de mensajería (fotos, vídeos, documentos, ubicaciones, contactos y notas de voz):
--  * Fotos, vídeos y documentos: el destinatario los descarga en su dispositivo y desaparecen del servidor.
--  * Fotos y vídeos que nadie abre en 7 días caducan y se borran. Las notas de voz caducan a los 7 días aunque se escuchen.
-- Para que la caducidad también se aplique con la app cerrada, ejecuta después mensajes_caducidad_servidor_migracion.sql.
begin;

alter table public.rellano_messages
  add column attachment_kind text check (attachment_kind in ('photo', 'video', 'document', 'location', 'contact', 'voice')),
  add column attachment_path text,
  add column attachment_name text check (attachment_name is null or char_length(attachment_name) <= 200),
  add column attachment_mime text,
  add column attachment_size bigint check (attachment_size is null or attachment_size between 1 and 26214400),
  add column attachment_data jsonb,
  add column attachment_opened_at timestamptz,
  add column attachment_expired_at timestamptz;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rellano-message-attachments', 'rellano-message-attachments', false, 26214400,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/quicktime', 'video/webm',
    'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg',
    'application/pdf', 'text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation']);

create policy "rellano_msg_attachments_insert_owner" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'rellano-message-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
-- Lee el propietario de la carpeta o el destinatario mientras el adjunto no haya caducado.
create policy "rellano_msg_attachments_read" on storage.objects
  for select to authenticated using (
    bucket_id = 'rellano-message-attachments'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.rellano_messages m
        where m.attachment_path = name and m.recipient_id = (select auth.uid())
          and m.attachment_expired_at is null
      )
    )
  );
-- Borra el destinatario tras descargarlo, cualquiera de los dos si caducó, o el remitente si el mensaje no llegó a crearse.
create policy "rellano_msg_attachments_delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'rellano-message-attachments'
    and (
      exists (
        select 1 from public.rellano_messages m
        where m.attachment_path = name and m.recipient_id = (select auth.uid())
          and m.attachment_expired_at is null and m.attachment_kind <> 'voice'
      )
      or exists (
        select 1 from public.rellano_messages m
        where m.attachment_path = name and m.attachment_expired_at is not null
          and (select auth.uid()) in (m.sender_id, m.recipient_id)
      )
      or (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and not exists (select 1 from public.rellano_messages m where m.attachment_path = name)
      )
    )
  );

create function public.rellano_send_attachment_message(
  p_recipient uuid, p_kind text, p_label text, p_path text, p_name text, p_mime text, p_size bigint, p_data jsonb
) returns public.rellano_messages
language plpgsql security definer set search_path = ''
as $$
declare result public.rellano_messages;
begin
  if auth.uid() is null or p_recipient is null or p_recipient = auth.uid()
    or p_kind is null or p_kind not in ('photo', 'video', 'document', 'location', 'contact', 'voice')
    or p_label is null or char_length(btrim(p_label)) not between 1 and 200 then
    raise exception 'Adjunto no válido';
  end if;
  if not exists (select 1 from public.rellano_profiles where id = p_recipient) then
    raise exception 'Destinatario no encontrado';
  end if;
  if p_kind in ('photo', 'video', 'document', 'voice') then
    if p_path is null or split_part(p_path, '/', 1) <> auth.uid()::text
      or p_size is null or p_size not between 1 and 26214400
      or not exists (select 1 from storage.objects o
        where o.bucket_id = 'rellano-message-attachments' and o.name = p_path) then
      raise exception 'Archivo no válido';
    end if;
    if p_kind = 'voice' then
      if p_data is null or jsonb_typeof(p_data) <> 'object' or jsonb_typeof(p_data->'duration') <> 'number'
        or (p_data->>'duration')::numeric not between 0 and 3600 then
        raise exception 'Nota de voz no válida';
      end if;
    elsif p_data is not null then
      raise exception 'Archivo no válido';
    end if;
  elsif p_kind = 'location' then
    if p_path is not null or p_data is null or jsonb_typeof(p_data) <> 'object'
      or jsonb_typeof(p_data->'lat') <> 'number' or jsonb_typeof(p_data->'lng') <> 'number'
      or (p_data->>'lat')::numeric not between -90 and 90
      or (p_data->>'lng')::numeric not between -180 and 180 then
      raise exception 'Ubicación no válida';
    end if;
  else
    if p_path is not null or p_data is null or jsonb_typeof(p_data) <> 'object'
      or jsonb_typeof(p_data->'name') <> 'string'
      or char_length(btrim(p_data->>'name')) not between 1 and 80 then
      raise exception 'Contacto no válido';
    end if;
  end if;
  insert into public.rellano_messages
    (sender_id, recipient_id, body, attachment_kind, attachment_path, attachment_name, attachment_mime, attachment_size, attachment_data)
  values (auth.uid(), p_recipient, btrim(p_label), p_kind, p_path, left(p_name, 200), p_mime, p_size, p_data)
  returning * into result;
  return result;
end;
$$;

-- Borra los datos del adjunto abierto. Para archivos exige que el cliente ya haya eliminado el objeto de Storage.
create function public.rellano_finish_attachment(p_message bigint)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare item public.rellano_messages;
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  select * into item from public.rellano_messages
  where id = p_message and recipient_id = auth.uid() and attachment_kind is not null and attachment_kind <> 'voice';
  if not found then raise exception 'Adjunto no encontrado'; end if;
  if item.attachment_expired_at is not null then raise exception 'El adjunto ha caducado'; end if;
  if item.attachment_opened_at is not null then return item.attachment_opened_at; end if;
  if item.attachment_path is not null and exists (
    select 1 from storage.objects o
    where o.bucket_id = 'rellano-message-attachments' and o.name = item.attachment_path
  ) then
    raise exception 'El archivo aún no se ha eliminado';
  end if;
  update public.rellano_messages
  set attachment_opened_at = now(), attachment_path = null, attachment_name = null,
      attachment_mime = null, attachment_size = null, attachment_data = null,
      body = 'Adjunto descargado', read_at = coalesce(read_at, now())
  where id = p_message
  returning attachment_opened_at into item.attachment_opened_at;
  return item.attachment_opened_at;
end;
$$;

-- Aplica la regla de los 7 días. Con p_user nulo afecta a todos los mensajes (lo usa la tarea del servidor).
-- Cuando el objeto ya no existe en Storage, limpia los datos del mensaje.
create function public.rellano_apply_attachment_expiry(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.rellano_messages m
  set attachment_path = null, attachment_name = null, attachment_mime = null, attachment_size = null
  where m.attachment_expired_at is not null and m.attachment_path is not null
    and (p_user is null or p_user in (m.sender_id, m.recipient_id))
    and not exists (select 1 from storage.objects o
      where o.bucket_id = 'rellano-message-attachments' and o.name = m.attachment_path);
  update public.rellano_messages m
  set attachment_expired_at = now(),
      body = case m.attachment_kind when 'photo' then 'Foto caducada' when 'video' then 'Vídeo caducado' else 'Nota de voz caducada' end
  where m.attachment_path is not null and m.attachment_expired_at is null
    and m.created_at < now() - interval '7 days'
    and (p_user is null or p_user in (m.sender_id, m.recipient_id))
    and (m.attachment_kind = 'voice' or (m.attachment_kind in ('photo', 'video') and m.attachment_opened_at is null));
end;
$$;

-- La app la llama al abrirse: aplica la caducidad y devuelve las rutas que el cliente debe borrar de Storage.
create function public.rellano_expire_attachments()
returns setof text language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  perform public.rellano_apply_attachment_expiry(auth.uid());
  return query
    select m.attachment_path from public.rellano_messages m
    where m.attachment_expired_at is not null and m.attachment_path is not null
      and auth.uid() in (m.sender_id, m.recipient_id)
    limit 50;
end;
$$;

revoke all on function public.rellano_send_attachment_message(uuid, text, text, text, text, text, bigint, jsonb) from public, anon;
revoke all on function public.rellano_finish_attachment(bigint) from public, anon;
revoke all on function public.rellano_apply_attachment_expiry(uuid) from public, anon, authenticated;
revoke all on function public.rellano_expire_attachments() from public, anon;
grant execute on function public.rellano_send_attachment_message(uuid, text, text, text, text, text, bigint, jsonb) to authenticated;
grant execute on function public.rellano_finish_attachment(bigint) to authenticated;
grant execute on function public.rellano_expire_attachments() to authenticated;

commit;
