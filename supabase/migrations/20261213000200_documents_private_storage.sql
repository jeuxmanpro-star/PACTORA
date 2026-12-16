-- PACTORA document domain: organization-scoped metadata and private object storage.
-- Apply after 20261213000100_initial_workspace_foundation.sql.
-- Upload flow: create document -> upload object to org/document/version/file -> register version.
-- Objects are never public; reads require a registered version and active organization membership.

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  title text not null,
  document_type text not null default 'other',
  status text not null default 'active',
  description text,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint documents_title_length check (char_length(trim(title)) between 1 and 200),
  constraint documents_type_allowed check (document_type in ('quote', 'invoice', 'receipt', 'contract', 'purchase_order', 'delivery_note', 'identity', 'other')),
  constraint documents_status_allowed check (status in ('active', 'archived')),
  constraint documents_archive_consistency check (
    (status = 'active' and archived_at is null) or
    (status = 'archived' and archived_at is not null)
  )
);

create index documents_org_updated_idx
  on public.documents (organization_id, updated_at desc)
  where archived_at is null;

create table public.document_versions (
  id uuid primary key,
  document_id uuid not null references public.documents(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  version_number integer not null,
  storage_path text not null unique,
  original_filename text not null,
  mime_type text not null,
  byte_size bigint not null,
  checksum_sha256 text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint document_versions_number_positive check (version_number > 0),
  constraint document_versions_filename_length check (char_length(original_filename) between 1 and 255),
  constraint document_versions_mime_length check (char_length(mime_type) between 1 and 160),
  constraint document_versions_size_positive check (byte_size > 0 and byte_size <= 52428800),
  constraint document_versions_checksum_format check (checksum_sha256 is null or checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint document_versions_storage_path_shape check (
    storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$'
  ),
  unique (document_id, version_number),
  unique (id, organization_id)
);

create index document_versions_document_idx
  on public.document_versions (document_id, version_number desc);

alter table public.documents enable row level security;
alter table public.document_versions enable row level security;

grant select, insert on public.documents to authenticated;
grant update (title, document_type, status, description, archived_at) on public.documents to authenticated;
grant select, insert on public.document_versions to authenticated;

create or replace function public.set_document_updated_by()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger documents_set_updated_at
before update on public.documents
for each row execute function public.set_updated_at();

create trigger documents_set_updated_by
before update on public.documents
for each row execute function public.set_document_updated_by();

create policy "documents_select_active_org_members"
on public.documents for select to authenticated
using (public.is_org_member(organization_id));

create policy "documents_insert_active_org_members"
on public.documents for insert to authenticated
with check (
  created_by = auth.uid()
  and public.is_org_member(organization_id)
);

create policy "documents_update_creator_or_managers"
on public.documents for update to authenticated
using (
  public.is_org_member(organization_id)
  and (created_by = auth.uid() or public.is_org_admin(organization_id)
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = documents.organization_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role = 'manager'
    ))
)
with check (
  public.is_org_member(organization_id)
  and (created_by = auth.uid() or public.is_org_admin(organization_id)
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = documents.organization_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role = 'manager'
    ))
);

create policy "document_versions_select_org_members"
on public.document_versions for select to authenticated
using (
  public.is_org_member(organization_id)
  and exists (
    select 1 from public.documents d
    where d.id = document_versions.document_id
      and d.organization_id = document_versions.organization_id
  )
);

create policy "document_versions_insert_org_members"
on public.document_versions for insert to authenticated
with check (
  created_by = auth.uid()
  and public.is_org_member(organization_id)
  and exists (
    select 1 from public.documents d
    where d.id = document_versions.document_id
      and d.organization_id = document_versions.organization_id
      and d.status = 'active'
  )
  and storage_path = organization_id::text || '/' || document_id::text || '/' || id::text || '/' || split_part(storage_path, '/', 4)
 );

create or replace function public.audit_document_version_insert()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    'document.version_uploaded',
    'document',
    new.document_id,
    jsonb_build_object('version_id', new.id, 'version_number', new.version_number, 'mime_type', new.mime_type, 'byte_size', new.byte_size)
  );
  return new;
end;
$$;

create or replace function public.audit_document_update()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    case when new.status = 'archived' and old.status <> 'archived' then 'document.archived' else 'document.updated' end,
    'document',
    new.id,
    jsonb_build_object('status', new.status, 'title', new.title, 'document_type', new.document_type)
  );
  return new;
end;
$$;

revoke all on function public.audit_document_version_insert() from public;
revoke all on function public.audit_document_update() from public;

create trigger document_versions_audit_insert
after insert on public.document_versions
for each row execute function public.audit_document_version_insert();
create trigger documents_audit_update
after update on public.documents
for each row execute function public.audit_document_update();

-- Create the bucket as private. File-size and MIME restrictions are enforced here
-- as an additional boundary; the application must validate them before upload too.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pactora-private-documents',
  'pactora-private-documents',
  false,
  52428800,
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Upload is possible only beneath an existing document in an organization
-- the caller currently belongs to. The UUID path is org/document/version/file.
create policy "pactora_document_objects_insert_members"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'pactora-private-documents'
  and array_length(storage.foldername(name), 1) = 3
  and exists (
    select 1 from public.documents d
    where d.organization_id::text = (storage.foldername(name))[1]
      and d.id::text = (storage.foldername(name))[2]
      and d.status = 'active'
      and public.is_org_member(d.organization_id)
  )
);

-- Downloads require a registered version; an unregistered upload is not readable.
create policy "pactora_document_objects_select_registered_members"
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-private-documents'
  and exists (
    select 1
    from public.document_versions v
    join public.documents d
      on d.id = v.document_id
     and d.organization_id = v.organization_id
    where v.storage_path = storage.objects.name
      and v.organization_id::text = (storage.foldername(storage.objects.name))[1]
      and d.status = 'active'
      and public.is_org_member(v.organization_id)
  )
);

-- No client update/delete policy is provided for version records or stored objects.
-- Replacements create a new immutable version. Retention/deletion is a privileged
-- server workflow and must be audited before it is implemented.
