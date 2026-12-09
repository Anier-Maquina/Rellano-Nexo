-- Ejecutar una sola vez en el editor SQL del proyecto Supabase.
begin;

create table public.rellano_ads (
  id uuid primary key,
  owner_id uuid not null references auth.users(id),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null check (char_length(btrim(description)) between 1 and 1000),
  image_path text not null,
  active boolean not null default false,
  paid_until timestamptz,
  stripe_checkout_id text unique,
  stripe_subscription_id text unique,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.rellano_ads enable row level security;
revoke all on public.rellano_ads from public, anon, authenticated;
grant all on public.rellano_ads to service_role;
grant select (id, title, description, image_path, paid_until, created_at)
  on public.rellano_ads to authenticated;
create policy "rellano_ads_read_active" on public.rellano_ads for select to authenticated
  using (active and paid_until > now());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rellano-ad-images', 'rellano-ad-images', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']);

create policy "rellano_ad_images_upload_owner" on storage.objects for insert to authenticated
  with check (bucket_id = 'rellano-ad-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "rellano_ad_images_read_active" on storage.objects for select to authenticated
  using (bucket_id = 'rellano-ad-images' and exists (
    select 1 from public.rellano_ads a where a.image_path = name
  ));

-- A newer Stripe snapshot must not be overwritten by an older concurrent webhook.
create function public.rellano_update_ad_subscription(
  p_ad_id uuid, p_subscription_id text, p_active boolean,
  p_paid_until timestamptz, p_checked_at timestamptz
) returns boolean language plpgsql security definer set search_path = ''
as $$
declare updated integer;
begin
  update public.rellano_ads
  set active = p_active, paid_until = p_paid_until,
      stripe_subscription_id = p_subscription_id, checked_at = p_checked_at
  where id = p_ad_id
    and (stripe_subscription_id is null or stripe_subscription_id = p_subscription_id)
    and (checked_at is null or checked_at < p_checked_at);
  get diagnostics updated = row_count;
  return updated > 0;
end;
$$;
revoke all on function public.rellano_update_ad_subscription(uuid, text, boolean, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.rellano_update_ad_subscription(uuid, text, boolean, timestamptz, timestamptz) to service_role;
notify pgrst, 'reload schema';
commit;
