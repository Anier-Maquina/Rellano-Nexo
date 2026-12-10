-- Ejecutar una vez después de comunidad_supabase.sql, antes de publicar la nueva interfaz.
begin;

alter table public.rellano_community_documents
  add column recipient_ids uuid[],
  add column listed boolean not null default true,
  add constraint rellano_document_recipients_limit
    check (recipient_ids is null or cardinality(recipient_ids) between 1 and 200);

alter table public.rellano_messages
  add column document_id uuid references public.rellano_community_documents(id);

drop policy "rellano_community_documents_read" on public.rellano_community_documents;
create policy "rellano_community_documents_read" on public.rellano_community_documents
  for select to authenticated using (
    (listed and recipient_ids is null)
    or author_id = (select auth.uid())
    or (select auth.uid()) = any (recipient_ids)
  );

drop policy "rellano_docs_read_authenticated" on storage.objects;
create policy "rellano_docs_read_authorized" on storage.objects
  for select to authenticated using (
    bucket_id = 'rellano-community-docs'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.rellano_community_documents d
        where d.file_path = name
      )
    )
  );

drop function public.rellano_publish_community_document(text, text, text);
create function public.rellano_publish_community_document(
  p_category text, p_title text, p_file_path text, p_recipient_ids uuid[]
) returns public.rellano_community_documents
language plpgsql security definer set search_path = ''
as $$
declare
  result public.rellano_community_documents;
  display_name text;
  recipients uuid[];
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  if p_category is null or p_category not in ('acta', 'presupuesto')
    or p_title is null or char_length(btrim(p_title)) not between 1 and 120
    or p_file_path is null or split_part(p_file_path, '/', 1) <> auth.uid()::text
    or not exists (select 1 from storage.objects o
      where o.bucket_id = 'rellano-community-docs' and o.name = p_file_path) then
    raise exception 'Documento no válido';
  end if;
  if p_recipient_ids is not null and cardinality(p_recipient_ids) > 0 then
    if cardinality(p_recipient_ids) > 200 or array_position(p_recipient_ids, null) is not null then
      raise exception 'Destinatarios no válidos';
    end if;
    select array_agg(distinct id) into recipients
    from unnest(p_recipient_ids) as chosen(id)
    where id <> auth.uid() and exists (
      select 1 from public.rellano_friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = id)
          or (f.addressee_id = auth.uid() and f.requester_id = id))
    );
    if recipients is null or cardinality(recipients) <> cardinality(p_recipient_ids) then
      raise exception 'Uno o más contactos ya no están disponibles';
    end if;
  end if;
  select left(profile.display_name, 80) into display_name
  from public.rellano_profiles profile where profile.id = auth.uid();
  if display_name is null then raise exception 'Perfil no encontrado'; end if;

  insert into public.rellano_community_documents
    (author_id, author_name, category, title, file_path, recipient_ids)
  values (auth.uid(), display_name, p_category, btrim(p_title), p_file_path, recipients)
  returning * into result;

  if recipients is not null then
    insert into public.rellano_messages (sender_id, recipient_id, body, document_id)
    select auth.uid(), recipient, result.title, result.id
    from unnest(recipients) as chosen(recipient);
  end if;
  return result;
end;
$$;

create function public.rellano_hide_community_document(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Se requiere una sesión'; end if;
  update public.rellano_community_documents set listed = false
  where id = p_id and author_id = auth.uid() and listed;
  if not found then raise exception 'Documento no encontrado'; end if;
end;
$$;

revoke all on function public.rellano_publish_community_document(text, text, text, uuid[]) from public, anon;
revoke all on function public.rellano_hide_community_document(uuid) from public, anon;
grant execute on function public.rellano_publish_community_document(text, text, text, uuid[]) to authenticated;
grant execute on function public.rellano_hide_community_document(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
