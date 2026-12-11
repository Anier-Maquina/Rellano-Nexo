-- Ejecutar una vez después de mensajes_adjuntos_efimeros_migracion.sql.
-- Caducidad en el servidor: los adjuntos que cumplen 7 días (fotos y vídeos sin abrir, y notas de voz)
-- se borran de Storage aunque nadie abra la app. Una tarea de pg_cron lo ejecuta cada 30 minutos.
--
-- Requisitos previos (una sola vez, en el SQL Editor de Supabase):
--   select vault.create_secret('https://TU-PROYECTO.supabase.co', 'rellano_project_url');
--   select vault.create_secret('TU_SERVICE_ROLE_KEY', 'rellano_service_role_key');
-- La clave service_role solo queda en Vault; nunca la pongas en el código de la app.
begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- pg_net envía las peticiones al terminar la transacción; la siguiente ejecución limpia los datos de los ya borrados.
create function public.rellano_purge_expired_attachments()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  base text;
  service_key text;
  item record;
  requested integer := 0;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'rellano_project_url';
  select decrypted_secret into service_key from vault.decrypted_secrets where name = 'rellano_service_role_key';
  if base is null or service_key is null then
    raise exception 'Faltan los secretos rellano_project_url y rellano_service_role_key en Vault';
  end if;
  perform public.rellano_apply_attachment_expiry(null);
  for item in
    select m.attachment_path from public.rellano_messages m
    where m.attachment_expired_at is not null and m.attachment_path is not null
    order by m.id limit 200
  loop
    perform net.http_delete(
      url := rtrim(base, '/') || '/storage/v1/object/rellano-message-attachments/' || item.attachment_path,
      headers := jsonb_build_object('Authorization', 'Bearer ' || service_key, 'apikey', service_key)
    );
    requested := requested + 1;
  end loop;
  return requested;
end;
$$;

revoke all on function public.rellano_purge_expired_attachments() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'rellano-purge-expired-attachments';
select cron.schedule('rellano-purge-expired-attachments', '*/30 * * * *', 'select public.rellano_purge_expired_attachments()');

commit;
