-- Private, organization-scoped reusable signature image library.
-- Assets are separate from signature requests: an image alone is not evidence of consent.
create table public.signature_assets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  display_name text not null,
  storage_path text not null unique,
  mime_type text not null,
  byte_size bigint not null,
  width integer not null,
  height integer not null,
  checksum_sha256 text not null,
  upload_status text not null default 'pending',
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  constraint signature_assets_name check (char_length(btrim(display_name)) between 1 and 120),
  constraint signature_assets_path check (
    storage_path = organization_id::text || '/' || id::text || '/' ||
    case mime_type when 'image/png' then 'signature.png'
      when 'image/jpeg' then 'signature.jpg'
      when 'image/webp' then 'signature.webp' end
  ),
  constraint signature_assets_mime check (mime_type in ('image/png','image/jpeg','image/webp')),
  constraint signature_assets_size check (byte_size between 1 and 5242880),
  constraint signature_assets_dimensions check (width between 1 and 4000 and height between 1 and 4000),
  constraint signature_assets_checksum check (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint signature_assets_upload_state check (
    (upload_status = 'pending' and ready_at is null) or
    (upload_status = 'ready' and ready_at is not null)
  ),
  unique (id, organization_id)
);

create index signature_assets_org_created_idx
  on public.signature_assets(organization_id, created_at desc);

alter table public.signature_assets enable row level security;
grant select, insert on public.signature_assets to authenticated;

create policy "signature_assets_select_org_members"
on public.signature_assets for select to authenticated
using (
  public.is_org_member(organization_id)
  and (
    upload_status = 'ready'
    or (upload_status = 'pending' and created_by = auth.uid())
  )
);

create policy "signature_assets_insert_org_members"
on public.signature_assets for insert to authenticated
with check (
  created_by = auth.uid()
  and upload_status = 'pending'
  and ready_at is null
  and public.is_org_member(organization_id)
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pactora-signature-assets',
  'pactora-signature-assets',
  false,
  5242880,
  array['image/png','image/jpeg','image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- An object can only be uploaded after its pending metadata row exists.
create policy "pactora_signature_assets_insert_owner"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'pactora-signature-assets'
  and array_length(storage.foldername(name), 1) = 2
  and exists (
    select 1 from public.signature_assets a
    where a.storage_path = storage.objects.name
      and a.organization_id::text = (storage.foldername(name))[1]
      and a.id::text = (storage.foldername(name))[2]
      and a.created_by = auth.uid()
      and a.upload_status = 'pending'
      and public.is_org_member(a.organization_id)
  )
);

-- Downloads are possible only after the upload has been finalized.
create policy "pactora_signature_assets_select_ready_members"
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-signature-assets'
  and exists (
    select 1 from public.signature_assets a
    where a.storage_path = storage.objects.name
      and a.upload_status = 'ready'
      and public.is_org_member(a.organization_id)
  )
);

create or replace function public.complete_signature_asset_upload(target_asset_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  asset public.signature_assets%rowtype;
begin
  select * into asset
  from public.signature_assets
  where id = target_asset_id
  for update;

  if not found or asset.created_by <> auth.uid()
     or asset.upload_status <> 'pending'
     or not public.is_org_member(asset.organization_id) then
    raise exception 'Signature asset upload cannot be finalized' using errcode = '42501';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-signature-assets'
      and o.name = asset.storage_path
  ) then
    raise exception 'Signature asset object is missing' using errcode = '23503';
  end if;

  update public.signature_assets
  set upload_status = 'ready', ready_at = now()
  where id = target_asset_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    asset.organization_id, auth.uid(), 'signature.asset_uploaded',
    'signature_asset', asset.id,
    jsonb_build_object('mime_type', asset.mime_type, 'byte_size', asset.byte_size,
      'checksum_sha256', asset.checksum_sha256)
  );
end;
$$;

revoke all on function public.complete_signature_asset_upload(uuid) from public;
grant execute on function public.complete_signature_asset_upload(uuid) to authenticated;

-- No client-side update or delete policy exists for assets or their stored objects.
-- The checksum is supplied by the browser in this first library iteration; a later
-- evidence service must independently hash the stored bytes before relying on it.
