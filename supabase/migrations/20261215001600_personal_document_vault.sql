-- Personal workspace document vault: independent from organization membership.
-- Objects and metadata are scoped directly to auth.uid(); no organization grants apply.

create table public.personal_documents (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  title text not null,
  category text not null default 'other' check (category in (
    'identity','education','employment','finance','health_admin','housing','legal','certificate','other'
  )),
  description text,
  status text not null default 'active' check (status in ('active','archived')),
  expires_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint personal_documents_title_length check (char_length(btrim(title)) between 2 and 160),
  constraint personal_documents_description_length check (description is null or char_length(description) <= 2000),
  constraint personal_documents_archive_state check (
    (status = 'active' and archived_at is null) or (status = 'archived' and archived_at is not null)
  )
);
create index personal_documents_owner_updated_idx
  on public.personal_documents(owner_user_id, updated_at desc)
  where status = 'active';
create index personal_documents_owner_expiry_idx
  on public.personal_documents(owner_user_id, expires_on)
  where status = 'active' and expires_on is not null;

create table public.personal_document_versions (
  id uuid primary key,
  document_id uuid not null references public.personal_documents(id) on delete restrict,
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  storage_path text not null unique,
  original_filename text not null check (char_length(original_filename) between 1 and 255),
  mime_type text not null check (char_length(mime_type) between 1 and 160),
  byte_size bigint not null check (byte_size > 0 and byte_size <= 52428800),
  checksum_sha256 text not null check (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  unique(document_id, version_number),
  unique(id, owner_user_id),
  constraint personal_document_versions_storage_path check (
    storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$'
  )
);
create index personal_document_versions_owner_doc_idx
  on public.personal_document_versions(owner_user_id, document_id, version_number desc);

create table public.personal_document_events (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  document_id uuid not null references public.personal_documents(id) on delete restrict,
  event_type text not null check (event_type in ('document.created','document.updated','document.archived','document.restored','version.uploaded')),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index personal_document_events_owner_doc_idx
  on public.personal_document_events(owner_user_id, document_id, created_at desc);

alter table public.personal_documents enable row level security;
alter table public.personal_document_versions enable row level security;
alter table public.personal_document_events enable row level security;

grant select, insert, update on public.personal_documents to authenticated;
grant select, insert on public.personal_document_versions to authenticated;
grant select on public.personal_document_events to authenticated;

create policy personal_documents_select_owner on public.personal_documents
for select to authenticated using (owner_user_id = auth.uid());
create policy personal_documents_insert_owner on public.personal_documents
for insert to authenticated with check (owner_user_id = auth.uid());
create policy personal_documents_update_owner on public.personal_documents
for update to authenticated using (owner_user_id = auth.uid())
with check (owner_user_id = auth.uid());

create policy personal_document_versions_select_owner on public.personal_document_versions
for select to authenticated using (
  owner_user_id = auth.uid()
  and exists (
    select 1 from public.personal_documents d
    where d.id = personal_document_versions.document_id
      and d.owner_user_id = auth.uid()
  )
);
create policy personal_document_versions_insert_owner on public.personal_document_versions
for insert to authenticated with check (
  owner_user_id = auth.uid()
  and exists (
    select 1 from public.personal_documents d
    where d.id = personal_document_versions.document_id
      and d.owner_user_id = auth.uid()
      and d.status = 'active'
  )
  and storage_path = owner_user_id::text || '/' || document_id::text || '/' || id::text || '/' || split_part(storage_path, '/', 4)
);
create policy personal_document_events_select_owner on public.personal_document_events
for select to authenticated using (owner_user_id = auth.uid());

create or replace function public.guard_personal_document_update()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if new.id is distinct from old.id
    or new.owner_user_id is distinct from old.owner_user_id
    or new.created_at is distinct from old.created_at then
    raise exception 'Personal document ownership and identity are immutable' using errcode = '23514';
  end if;
  if old.status = 'archived' and new.status = 'active' then
    new.archived_at := null;
  elsif old.status = 'active' and new.status = 'archived' then
    new.archived_at := coalesce(new.archived_at, now());
  elsif new.status = old.status then
    new.archived_at := old.archived_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.guard_personal_document_update() from public;
create trigger personal_documents_guard_update
before update on public.personal_documents
for each row execute function public.guard_personal_document_update();

create or replace function public.audit_personal_document_change()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare action_name text;
begin
  if tg_op = 'INSERT' then
    action_name := 'document.created';
  elsif old.status = 'active' and new.status = 'archived' then
    action_name := 'document.archived';
  elsif old.status = 'archived' and new.status = 'active' then
    action_name := 'document.restored';
  else
    action_name := 'document.updated';
  end if;
  insert into public.personal_document_events(owner_user_id,document_id,event_type,metadata)
  values (new.owner_user_id,new.id,action_name,
    jsonb_build_object('title',new.title,'category',new.category,'expires_on',new.expires_on));
  return new;
end;
$$;
revoke all on function public.audit_personal_document_change() from public;
create trigger personal_documents_audit_change
after insert or update on public.personal_documents
for each row execute function public.audit_personal_document_change();

create or replace function public.audit_personal_document_version()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.personal_document_events(owner_user_id,document_id,event_type,metadata)
  values (new.owner_user_id,new.document_id,'version.uploaded',
    jsonb_build_object('version_id',new.id,'version_number',new.version_number,
      'mime_type',new.mime_type,'byte_size',new.byte_size,'checksum_sha256',new.checksum_sha256));
  return new;
end;
$$;
revoke all on function public.audit_personal_document_version() from public;
create trigger personal_document_versions_audit_insert
after insert on public.personal_document_versions
for each row execute function public.audit_personal_document_version();


-- Atomic version registration: serialize writers per document and assign the next sequence number.
create or replace function public.register_personal_document_version(
  p_document_id uuid,
  p_version_id uuid,
  p_storage_path text,
  p_original_filename text,
  p_mime_type text,
  p_byte_size bigint,
  p_checksum_sha256 text
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $
declare
  v_owner uuid;
  v_status text;
  v_version_number integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select owner_user_id, status
    into v_owner, v_status
    from public.personal_documents
    where id = p_document_id
    for update;

  if not found or v_owner <> auth.uid() or v_status <> 'active' then
    raise exception 'Personal document unavailable' using errcode = '42501';
  end if;

  if p_storage_path <> auth.uid()::text || '/' || p_document_id::text || '/' ||
      p_version_id::text || '/' || p_original_filename then
    raise exception 'Invalid personal document storage path' using errcode = '23514';
  end if;

  if not exists (
    select 1 from storage.objects
    where bucket_id = 'pactora-personal-documents'
      and name = p_storage_path
  ) then
    raise exception 'Uploaded personal object does not exist' using errcode = '23503';
  end if;

  select coalesce(max(version_number), 0) + 1
    into v_version_number
    from public.personal_document_versions
    where document_id = p_document_id and owner_user_id = auth.uid();

  insert into public.personal_document_versions(
    id, document_id, owner_user_id, version_number, storage_path,
    original_filename, mime_type, byte_size, checksum_sha256
  ) values (
    p_version_id, p_document_id, auth.uid(), v_version_number, p_storage_path,
    p_original_filename, p_mime_type, p_byte_size, p_checksum_sha256
  );

  return v_version_number;
end;
$;
revoke all on function public.register_personal_document_version(uuid, uuid, text, text, text, bigint, text) from public;
grant execute on function public.register_personal_document_version(uuid, uuid, text, text, text, bigint, text) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'pactora-personal-documents','pactora-personal-documents',false,52428800,
  array[
    'application/pdf','image/jpeg','image/png','image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain'
  ]
)
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create policy pactora_personal_objects_insert_owner on storage.objects
for insert to authenticated with check (
  bucket_id = 'pactora-personal-documents'
  and array_length(storage.foldername(name),1) = 3
  and exists (
    select 1 from public.personal_documents d
    where d.owner_user_id::text = (storage.foldername(name))[1]
      and d.id::text = (storage.foldername(name))[2]
      and d.status = 'active'
      and d.owner_user_id = auth.uid()
  )
);
create policy pactora_personal_objects_select_registered_owner on storage.objects
for select to authenticated using (
  bucket_id = 'pactora-personal-documents'
  and exists (
    select 1 from public.personal_document_versions v
    join public.personal_documents d on d.id = v.document_id and d.owner_user_id = v.owner_user_id
    where v.storage_path = storage.objects.name
      and v.owner_user_id::text = (storage.foldername(storage.objects.name))[1]
      and v.owner_user_id = auth.uid()
  )
);
-- Archived records remain downloadable by their owner; archival hides them from the active list,
-- but must not revoke access to retained personal evidence.
-- No client delete/update policy: versions and objects remain immutable.
