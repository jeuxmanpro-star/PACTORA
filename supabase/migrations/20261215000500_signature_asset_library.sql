-- Pactora Sign reusable private signature and stamp assets.
-- Files are private PNG objects; tenant membership is checked at both metadata and Storage layers.

create table public.signature_assets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  asset_type text not null check (asset_type in ('signature','stamp')),
  label text not null check (char_length(btrim(label)) between 2 and 100),
  storage_path text not null unique,
  mime_type text not null default 'image/png' check (mime_type = 'image/png'),
  byte_size bigint not null check (byte_size between 1 and 8388608),
  checksum_sha256 text not null check (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  image_width integer not null check (image_width between 1 and 4000),
  image_height integer not null check (image_height between 1 and 4000),
  status text not null default 'upload_pending'
    check (status in ('upload_pending','ready','archived','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint signature_assets_storage_path_shape check (
    storage_path = organization_id::text || '/' || id::text || '/' || id::text || '.png'
  ),
  constraint signature_assets_archive_consistency check (
    (status = 'archived' and archived_at is not null)
    or (status <> 'archived' and archived_at is null)
  ),
  unique (id, organization_id)
);

create index signature_assets_org_ready_idx
  on public.signature_assets (organization_id, asset_type, created_at desc)
  where status = 'ready';

alter table public.signature_assets enable row level security;
revoke all on public.signature_assets from anon, authenticated;
grant select, insert, update (status, archived_at, updated_at) on public.signature_assets to authenticated;

create policy signature_assets_select_org_members
on public.signature_assets for select to authenticated
using (
  status = 'ready'
  and public.is_org_member(organization_id)
);

-- Managers must be able to see their own pending metadata row so the Storage
-- INSERT policy can confirm the reservation before accepting the private object.
create policy signature_assets_select_pending_managers
on public.signature_assets for select to authenticated
using (
  status in ('upload_pending','failed')
  and public.can_manage_org(organization_id)
);

-- Managers retain read access to archived metadata for audit and recovery;
-- the active library and Storage policies still expose ready assets only.
create policy signature_assets_select_archived_managers
on public.signature_assets for select to authenticated
using (
  status = 'archived'
  and public.can_manage_org(organization_id)
);

create policy signature_assets_insert_managers
on public.signature_assets for insert to authenticated
with check (
  created_by = auth.uid()
  and status = 'upload_pending'
  and public.can_manage_org(organization_id)
);

create policy signature_assets_update_managers
on public.signature_assets for update to authenticated
using (public.can_manage_org(organization_id))
with check (
  public.can_manage_org(organization_id)
  and (
    (status = 'ready' and archived_at is null)
    or (status = 'archived' and archived_at is not null)
    or (status = 'failed' and archived_at is null)
  )
);

create or replace function public.set_signature_asset_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger signature_assets_set_updated_at
before update on public.signature_assets
for each row execute function public.set_signature_asset_updated_at();

create or replace function public.audit_signature_asset_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  action_name text;
begin
  if tg_op = 'INSERT' then
    action_name := 'signature_asset.upload_started';
  elsif new.status = 'ready' and old.status <> 'ready' then
    action_name := 'signature_asset.created';
  elsif new.status = 'archived' and old.status <> 'archived' then
    action_name := 'signature_asset.archived';
  else
    action_name := 'signature_asset.updated';
  end if;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id,
    auth.uid(),
    action_name,
    'signature_asset',
    new.id,
    jsonb_build_object(
      'asset_type', new.asset_type,
      'label', new.label,
      'status', new.status,
      'checksum_sha256', new.checksum_sha256,
      'byte_size', new.byte_size,
      'image_width', new.image_width,
      'image_height', new.image_height
    )
  );
  return new;
end;
$$;
revoke all on function public.audit_signature_asset_change() from public;
create trigger signature_assets_audit_insert
after insert on public.signature_assets
for each row execute function public.audit_signature_asset_change();
create trigger signature_assets_audit_update
after update of status on public.signature_assets
for each row execute function public.audit_signature_asset_change();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pactora-signature-assets', 'pactora-signature-assets', false, 8388608, array['image/png'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy pactora_signature_assets_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'pactora-signature-assets'
  and array_length(storage.foldername(name), 1) = 2
  and exists (
    select 1 from public.signature_assets a
    where a.organization_id::text = (storage.foldername(name))[1]
      and a.id::text = (storage.foldername(name))[2]
      and a.storage_path = name
      and a.status = 'upload_pending'
      and public.can_manage_org(a.organization_id)
  )
);

create policy pactora_signature_assets_select
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-signature-assets'
  and exists (
    select 1 from public.signature_assets a
    where a.storage_path = storage.objects.name
      and a.status = 'ready'
      and public.is_org_member(a.organization_id)
  )
);

-- No client update or delete policy: assets are immutable. Archiving hides an asset
-- from the active library without destroying the object or its audit history.
