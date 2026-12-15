-- PACTORA Stamp Studio: private, organization-scoped stamp asset library.
-- Objects are private and can only be read by active organization members.
-- Mutations are restricted to active owners, admins and managers.

create table public.stamp_assets (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  name text not null,
  storage_path text not null unique,
  mime_type text not null,
  byte_size bigint not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint stamp_assets_name_length check (char_length(trim(name)) between 1 and 120),
  constraint stamp_assets_mime_allowed check (mime_type in ('image/png','image/jpeg','image/webp')),
  constraint stamp_assets_size_limit check (byte_size between 1 and 5242880),
  constraint stamp_assets_storage_path_shape check (
    storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/(stamp\.png|stamp\.jpg|stamp\.webp)$'
  ),
  constraint stamp_assets_storage_path_org check (
    split_part(storage_path, '/', 1) = organization_id::text
    and split_part(storage_path, '/', 2) = id::text
  )
);

create index stamp_assets_org_created_idx
  on public.stamp_assets (organization_id, created_at desc)
  where archived_at is null;

alter table public.stamp_assets enable row level security;
grant select, insert on public.stamp_assets to authenticated;
grant update (archived_at) on public.stamp_assets to authenticated;

create policy stamp_assets_select_active_members
on public.stamp_assets for select to authenticated
using (archived_at is null and public.is_org_member(organization_id));

create policy stamp_assets_insert_managers
on public.stamp_assets for insert to authenticated
with check (
  created_by = auth.uid()
  and archived_at is null
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = stamp_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

create policy stamp_assets_archive_managers
on public.stamp_assets for update to authenticated
using (
  archived_at is null
  and
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = stamp_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
)
with check (
  archived_at is not null
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = stamp_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pactora-private-stamps','pactora-private-stamps',false,5242880,array['image/png','image/jpeg','image/webp'])
on conflict (id) do update
set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy pactora_stamp_objects_insert_managers
on storage.objects for insert to authenticated
with check (
  bucket_id = 'pactora-private-stamps'
  and array_length(storage.foldername(name), 1) = 2
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/stamp\.(png|jpg|webp)$'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

create policy pactora_stamp_objects_select_members
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-private-stamps'
  and exists (
    select 1 from public.stamp_assets s
    where s.storage_path = storage.objects.name
      and s.archived_at is null
      and public.is_org_member(s.organization_id)
  )
);


create or replace function public.audit_stamp_asset_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    case when tg_op = 'INSERT' then 'stamp.asset_created' else 'stamp.asset_archived' end,
    'stamp_asset',
    new.id,
    jsonb_build_object('name', new.name, 'mime_type', new.mime_type, 'byte_size', new.byte_size)
  );
  return new;
end;
$$;

revoke all on function public.audit_stamp_asset_change() from public;

create trigger stamp_assets_audit_insert
after insert on public.stamp_assets
for each row execute function public.audit_stamp_asset_change();

create trigger stamp_assets_audit_archive
after update of archived_at on public.stamp_assets
for each row when (old.archived_at is null and new.archived_at is not null)
execute function public.audit_stamp_asset_change();

-- Storage objects and asset rows are retained for auditability; no client delete policy.

  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

create policy pactora_stamp_objects_select_members
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-private-stamps'
  and exists (
    select 1 from public.stamp_assets s
    where s.storage_path = storage.objects.name
      and s.archived_at is null
      and public.is_org_member(s.organization_id)
  )
);


create or replace function public.audit_stamp_asset_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    case when tg_op = 'INSERT' then 'stamp.asset_created' else 'stamp.asset_archived' end,
    'stamp_asset',
    new.id,
    jsonb_build_object('name', new.name, 'mime_type', new.mime_type, 'byte_size', new.byte_size)
  );
  return new;
end;
$;

revoke all on function public.audit_stamp_asset_change() from public;

create trigger stamp_assets_audit_insert
after insert on public.stamp_assets
for each row execute function public.audit_stamp_asset_change();

create trigger stamp_assets_audit_archive
after update of archived_at on public.stamp_assets
for each row when (old.archived_at is null and new.archived_at is not null)
execute function public.audit_stamp_asset_change();

-- Storage objects and asset rows are retained for auditability; no client delete policy.

  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

create policy pactora_stamp_objects_select_members
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-private-stamps'
  and exists (
    select 1 from public.stamp_assets s
    where s.storage_path = storage.objects.name
      and s.archived_at is null
      and public.is_org_member(s.organization_id)
  )
);


create or replace function public.audit_stamp_asset_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    case when tg_op = 'INSERT' then 'stamp.asset_created' else 'stamp.asset_archived' end,
    'stamp_asset',
    new.id,
    jsonb_build_object('name', new.name, 'mime_type', new.mime_type, 'byte_size', new.byte_size)
  );
  return new;
end;
$;

revoke all on function public.audit_stamp_asset_change() from public;

create trigger stamp_assets_audit_insert
after insert on public.stamp_assets
for each row execute function public.audit_stamp_asset_change();

create trigger stamp_assets_audit_archive
after update of archived_at on public.stamp_assets
for each row when (old.archived_at is null and new.archived_at is not null)
execute function public.audit_stamp_asset_change();

-- Storage objects and asset rows are retained for auditability; no client delete policy.

  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

create policy pactora_stamp_objects_select_members
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-private-stamps'
  and exists (
    select 1 from public.stamp_assets s
    where s.storage_path = storage.objects.name
      and s.archived_at is null
      and public.is_org_member(s.organization_id)
  )
);


create or replace function public.audit_stamp_asset_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    case when tg_op = 'INSERT' then 'stamp.asset_created' else 'stamp.asset_archived' end,
    'stamp_asset',
    new.id,
    jsonb_build_object('name', new.name, 'mime_type', new.mime_type, 'byte_size', new.byte_size)
  );
  return new;
end;
$;

revoke all on function public.audit_stamp_asset_change() from public;

create trigger stamp_assets_audit_insert
after insert on public.stamp_assets
for each row execute function public.audit_stamp_asset_change();

create trigger stamp_assets_audit_archive
after update of archived_at on public.stamp_assets
for each row when (old.archived_at is null and new.archived_at is not null)
execute function public.audit_stamp_asset_change();

-- Storage objects and asset rows are retained for auditability; no client delete policy.
