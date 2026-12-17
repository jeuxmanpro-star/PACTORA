-- Stamp applications become first-class, immutable evidence attached to a document version.
-- Registration of the output version, placement snapshot and audit event is one transaction.

alter table public.stamp_assets
  add column checksum_sha256 text;

alter table public.stamp_assets
  add constraint stamp_assets_checksum_format
  check (checksum_sha256 is null or checksum_sha256 ~ '^[a-f0-9]{64}$') not valid;

create or replace function public.require_stamp_asset_checksum()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.checksum_sha256 is null
     or char_length(new.checksum_sha256) <> 64
     or new.checksum_sha256 !~ '^[a-f0-9]+' then
    raise exception 'New stamp assets require a valid SHA-256 checksum' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtext(new.organization_id::text));
  if (
    select count(*) from public.stamp_assets s
    where s.organization_id = new.organization_id and s.archived_at is null
  ) >= 50 then
    raise exception 'An organization can keep at most 50 active stamp assets' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.require_stamp_asset_checksum() from public;

create trigger stamp_assets_checksum_required
before insert on public.stamp_assets
for each row execute function public.require_stamp_asset_checksum();
create table public.document_stamp_applications (
  id uuid primary key,
  organization_id uuid not null,
  document_id uuid not null,
  source_version_id uuid not null,
  output_version_id uuid not null,
  source_checksum_sha256 text not null,
  output_checksum_sha256 text not null,
  placement_count integer not null,
  placements jsonb not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint document_stamp_applications_document_fk
    foreign key (document_id, organization_id)
    references public.documents(id, organization_id) on delete restrict,
  constraint document_stamp_applications_source_fk
    foreign key (source_version_id, organization_id)
    references public.document_versions(id, organization_id) on delete restrict,
  constraint document_stamp_applications_output_fk
    foreign key (output_version_id, organization_id)
    references public.document_versions(id, organization_id) on delete restrict,
  constraint document_stamp_applications_output_unique unique (output_version_id),
  constraint document_stamp_applications_source_checksum check (source_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint document_stamp_applications_output_checksum check (output_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint document_stamp_applications_count check (placement_count between 1 and 30),
  constraint document_stamp_applications_placements check (
    jsonb_typeof(placements) = 'array'
    and jsonb_array_length(placements) = placement_count
  )
);

create index document_stamp_applications_document_idx
  on public.document_stamp_applications (organization_id, document_id, created_at desc);

alter table public.document_stamp_applications enable row level security;
grant select on public.document_stamp_applications to authenticated;

create policy document_stamp_applications_select_members
on public.document_stamp_applications for select to authenticated
using (
  public.is_org_member(organization_id)
  and exists (
    select 1 from public.documents d
    where d.id = document_stamp_applications.document_id
      and d.organization_id = document_stamp_applications.organization_id
  )
);

create or replace function public.guard_document_stamp_application_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Stamp application evidence is immutable' using errcode = '23514';
end;
$$;
revoke all on function public.guard_document_stamp_application_immutable() from public;

create trigger document_stamp_applications_immutable
before update or delete on public.document_stamp_applications
for each row execute function public.guard_document_stamp_application_immutable();

create or replace function public.register_stamp_application(
  target_organization_id uuid,
  target_document_id uuid,
  target_source_version_id uuid,
  target_output_version_id uuid,
  target_storage_path text,
  target_filename text,
  target_byte_size bigint,
  target_output_checksum_sha256 text,
  target_placements jsonb
)
returns table (version_id uuid, version_number integer, application_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  locked_document public.documents%rowtype;
  source_version public.document_versions%rowtype;
  latest_version_id uuid;
  next_version_number integer;
  new_application_id uuid := gen_random_uuid();
  placement_count integer;
  distinct_stamp_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to apply stamps' using errcode = '42501';
  end if;
  if target_output_version_id is null
     or target_output_version_id = target_source_version_id
     or target_filename is null
     or char_length(target_filename) not between 1 and 255
     or target_filename !~ '^[A-Za-z0-9._-]+('/' in target_filename) > 0 or position(chr(92) in target_filename) > 0
     or target_byte_size is null or target_byte_size < 1 or target_byte_size > 52428800
     or target_output_checksum_sha256 is null
     or target_output_checksum_sha256 !~ '^[a-f0-9]{64}$'
     or target_placements is null or jsonb_typeof(target_placements) <> 'array' then
    raise exception 'Invalid stamp application payload' using errcode = '22023';
  end if;

  placement_count := jsonb_array_length(target_placements);
  if placement_count < 1 or placement_count > 30 then
    raise exception 'A stamp application must contain between 1 and 30 placements' using errcode = '22023';
  end if;

  select d.* into locked_document
  from public.documents d
  where d.id = target_document_id
    and d.organization_id = target_organization_id
    and d.status = 'active'
    and d.archived_at is null
  for update;
  if not found then
    raise exception 'The target document is unavailable' using errcode = 'P0002';
  end if;

  select v.* into source_version
  from public.document_versions v
  where v.id = target_source_version_id
    and v.document_id = target_document_id
    and v.organization_id = target_organization_id
    and v.mime_type = 'application/pdf'
    and v.checksum_sha256 ~ '^[a-f0-9]{64}$'
  for share;
  if not found then
    raise exception 'The source PDF version is unavailable or has no valid checksum' using errcode = '23503';
  end if;

  select v.id into latest_version_id
  from public.document_versions v
  where v.document_id = target_document_id
    and v.organization_id = target_organization_id
  order by v.version_number desc
  limit 1;
  if latest_version_id is distinct from target_source_version_id then
    raise exception 'The source version is no longer the latest document version' using errcode = '40001';
  end if;
  select coalesce(max(v.version_number), 0) + 1 into next_version_number
  from public.document_versions v
  where v.document_id = target_document_id
    and v.organization_id = target_organization_id;

  if target_storage_path <> target_organization_id::text || '/' ||
      target_document_id::text || '/' || target_output_version_id::text || '/' || target_filename
     or target_storage_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$' then
    raise exception 'Invalid private PDF storage path' using errcode = '22023';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-private-documents'
      and o.name = target_storage_path
  ) then
    raise exception 'The uploaded PDF output object was not found' using errcode = '23503';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(target_placements) as p(
      stamp_id text, stamp_name text, stamp_sha256 text,
      page_number integer, x numeric, y numeric, width numeric, height numeric, rotation integer
    )
    where p.stamp_id is null
       or p.stamp_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or p.stamp_name is null or char_length(p.stamp_name) not between 1 and 120
       or p.stamp_sha256 is null or p.stamp_sha256 !~ '^[a-f0-9]{64}$'
       or p.page_number is null or p.page_number < 1 or p.page_number > 1000
       or p.x is null or p.y is null or p.width is null or p.height is null
       or p.x < 0 or p.y < 0 or p.width <= 0 or p.height <= 0
       or p.x + p.width > 1 or p.y + p.height > 1
       or p.rotation is null or p.rotation < 0 or p.rotation > 359
  ) then
    raise exception 'One or more stamp placements are invalid' using errcode = '22023';
  end if;

  select count(distinct p.stamp_id) into distinct_stamp_count
  from jsonb_to_recordset(target_placements) as p(stamp_id text);
  if distinct_stamp_count < 1 then
    raise exception 'At least one registered stamp asset is required' using errcode = '22023';
  end if;

  perform 1
  from public.stamp_assets s
  where s.organization_id = target_organization_id
    and s.id in (
      select p.stamp_id::uuid
      from jsonb_to_recordset(target_placements) as p(stamp_id text)
    )
    and s.archived_at is null
  order by s.id
  for share;
  if (
    select count(*) from public.stamp_assets s
    where s.organization_id = target_organization_id
      and s.id in (
        select p.stamp_id::uuid
        from jsonb_to_recordset(target_placements) as p(stamp_id text)
      )
      and s.archived_at is null
  ) <> distinct_stamp_count then
    raise exception 'A referenced stamp is archived or belongs to another organization' using errcode = '23503';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(target_placements) as p(stamp_id text, stamp_sha256 text)
    join public.stamp_assets s
      on s.id = p.stamp_id::uuid
     and s.organization_id = target_organization_id
    where s.checksum_sha256 is not null
      and s.checksum_sha256 <> p.stamp_sha256
  ) then
    raise exception 'A stamp asset checksum does not match its registered fingerprint' using errcode = '23514';
  end if;

  insert into public.document_versions (
    id, document_id, organization_id, version_number, storage_path,
    original_filename, mime_type, byte_size, checksum_sha256, created_by
  ) values (
    target_output_version_id, target_document_id, target_organization_id,
    next_version_number, target_storage_path, target_filename,
    'application/pdf', target_byte_size, target_output_checksum_sha256, auth.uid()
  );

  insert into public.document_stamp_applications (
    id, organization_id, document_id, source_version_id, output_version_id,
    source_checksum_sha256, output_checksum_sha256, placement_count, placements, created_by
  ) values (
    new_application_id, target_organization_id, target_document_id,
    source_version.id, target_output_version_id,
    source_version.checksum_sha256, target_output_checksum_sha256,
    placement_count, target_placements, auth.uid()
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'stamp.applied_to_document',
    'document_stamp_application', new_application_id,
    jsonb_build_object(
      'document_id', target_document_id,
      'source_version_id', source_version.id,
      'output_version_id', target_output_version_id,
      'source_checksum_sha256', source_version.checksum_sha256,
      'output_checksum_sha256', target_output_checksum_sha256,
      'placement_count', placement_count
    )
  );

  return query select target_output_version_id, next_version_number, new_application_id;
end;
$$;

revoke all on function public.register_stamp_application(
  uuid, uuid, uuid, uuid, text, text, bigint, text, jsonb
) from public, anon;
grant execute on function public.register_stamp_application(
  uuid, uuid, uuid, uuid, text, text, bigint, text, jsonb
) to authenticated;

 then
    raise exception 'New stamp assets require a valid SHA-256 checksum' using errcode = '23514';
  end if;
  return new;
end;
$;
revoke all on function public.require_stamp_asset_checksum() from public;

create trigger stamp_assets_checksum_required
before insert on public.stamp_assets
for each row execute function public.require_stamp_asset_checksum();

create table public.document_stamp_applications (
  id uuid primary key,
  organization_id uuid not null,
  document_id uuid not null,
  source_version_id uuid not null,
  output_version_id uuid not null,
  source_checksum_sha256 text not null,
  output_checksum_sha256 text not null,
  placement_count integer not null,
  placements jsonb not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint document_stamp_applications_document_fk
    foreign key (document_id, organization_id)
    references public.documents(id, organization_id) on delete restrict,
  constraint document_stamp_applications_source_fk
    foreign key (source_version_id, organization_id)
    references public.document_versions(id, organization_id) on delete restrict,
  constraint document_stamp_applications_output_fk
    foreign key (output_version_id, organization_id)
    references public.document_versions(id, organization_id) on delete restrict,
  constraint document_stamp_applications_output_unique unique (output_version_id),
  constraint document_stamp_applications_source_checksum check (source_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint document_stamp_applications_output_checksum check (output_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint document_stamp_applications_count check (placement_count between 1 and 30),
  constraint document_stamp_applications_placements check (
    jsonb_typeof(placements) = 'array'
    and jsonb_array_length(placements) = placement_count
  )
);

create index document_stamp_applications_document_idx
  on public.document_stamp_applications (organization_id, document_id, created_at desc);

alter table public.document_stamp_applications enable row level security;
grant select on public.document_stamp_applications to authenticated;

create policy document_stamp_applications_select_members
on public.document_stamp_applications for select to authenticated
using (
  public.is_org_member(organization_id)
  and exists (
    select 1 from public.documents d
    where d.id = document_stamp_applications.document_id
      and d.organization_id = document_stamp_applications.organization_id
  )
);

create or replace function public.guard_document_stamp_application_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Stamp application evidence is immutable' using errcode = '23514';
end;
$$;
revoke all on function public.guard_document_stamp_application_immutable() from public;

create trigger document_stamp_applications_immutable
before update or delete on public.document_stamp_applications
for each row execute function public.guard_document_stamp_application_immutable();

create or replace function public.register_stamp_application(
  target_organization_id uuid,
  target_document_id uuid,
  target_source_version_id uuid,
  target_output_version_id uuid,
  target_storage_path text,
  target_filename text,
  target_byte_size bigint,
  target_output_checksum_sha256 text,
  target_placements jsonb
)
returns table (version_id uuid, version_number integer, application_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  locked_document public.documents%rowtype;
  source_version public.document_versions%rowtype;
  latest_version_id uuid;
  next_version_number integer;
  new_application_id uuid := gen_random_uuid();
  placement_count integer;
  distinct_stamp_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to apply stamps' using errcode = '42501';
  end if;
  if target_output_version_id is null
     or target_output_version_id = target_source_version_id
     or target_filename is null
     or char_length(target_filename) not between 1 and 255
     or position('/' in target_filename) > 0 or position(chr(92) in target_filename) > 0
     or target_byte_size is null or target_byte_size < 1 or target_byte_size > 52428800
     or target_output_checksum_sha256 is null
     or target_output_checksum_sha256 !~ '^[a-f0-9]{64}$'
     or target_placements is null or jsonb_typeof(target_placements) <> 'array' then
    raise exception 'Invalid stamp application payload' using errcode = '22023';
  end if;

  placement_count := jsonb_array_length(target_placements);
  if placement_count < 1 or placement_count > 30 then
    raise exception 'A stamp application must contain between 1 and 30 placements' using errcode = '22023';
  end if;

  select d.* into locked_document
  from public.documents d
  where d.id = target_document_id
    and d.organization_id = target_organization_id
    and d.status = 'active'
    and d.archived_at is null
  for update;
  if not found then
    raise exception 'The target document is unavailable' using errcode = 'P0002';
  end if;

  select v.* into source_version
  from public.document_versions v
  where v.id = target_source_version_id
    and v.document_id = target_document_id
    and v.organization_id = target_organization_id
    and v.mime_type = 'application/pdf'
    and v.checksum_sha256 ~ '^[a-f0-9]{64}$'
  for share;
  if not found then
    raise exception 'The source PDF version is unavailable or has no valid checksum' using errcode = '23503';
  end if;

  select v.id into latest_version_id
  from public.document_versions v
  where v.document_id = target_document_id
    and v.organization_id = target_organization_id
  order by v.version_number desc
  limit 1;
  if latest_version_id is distinct from target_source_version_id then
    raise exception 'The source version is no longer the latest document version' using errcode = '40001';
  end if;
  select coalesce(max(v.version_number), 0) + 1 into next_version_number
  from public.document_versions v
  where v.document_id = target_document_id
    and v.organization_id = target_organization_id;

  if target_storage_path <> target_organization_id::text || '/' ||
      target_document_id::text || '/' || target_output_version_id::text || '/' || target_filename
     or target_storage_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$' then
    raise exception 'Invalid private PDF storage path' using errcode = '22023';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-private-documents'
      and o.name = target_storage_path
  ) then
    raise exception 'The uploaded PDF output object was not found' using errcode = '23503';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(target_placements) as p(
      stamp_id text, stamp_name text, stamp_sha256 text,
      page_number integer, x numeric, y numeric, width numeric, height numeric, rotation integer
    )
    where p.stamp_id is null
       or p.stamp_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or p.stamp_name is null or char_length(p.stamp_name) not between 1 and 120
       or p.stamp_sha256 is null or p.stamp_sha256 !~ '^[a-f0-9]{64}$'
       or p.page_number is null or p.page_number < 1 or p.page_number > 1000
       or p.x is null or p.y is null or p.width is null or p.height is null
       or p.x < 0 or p.y < 0 or p.width <= 0 or p.height <= 0
       or p.x + p.width > 1 or p.y + p.height > 1
       or p.rotation is null or p.rotation < 0 or p.rotation > 359
  ) then
    raise exception 'One or more stamp placements are invalid' using errcode = '22023';
  end if;

  select count(distinct p.stamp_id) into distinct_stamp_count
  from jsonb_to_recordset(target_placements) as p(stamp_id text);
  if distinct_stamp_count < 1 then
    raise exception 'At least one registered stamp asset is required' using errcode = '22023';
  end if;

  perform 1
  from public.stamp_assets s
  where s.organization_id = target_organization_id
    and s.id in (
      select p.stamp_id::uuid
      from jsonb_to_recordset(target_placements) as p(stamp_id text)
    )
    and s.archived_at is null
  order by s.id
  for share;
  if (
    select count(*) from public.stamp_assets s
    where s.organization_id = target_organization_id
      and s.id in (
        select p.stamp_id::uuid
        from jsonb_to_recordset(target_placements) as p(stamp_id text)
      )
      and s.archived_at is null
  ) <> distinct_stamp_count then
    raise exception 'A referenced stamp is archived or belongs to another organization' using errcode = '23503';
  end if;

  insert into public.document_versions (
    id, document_id, organization_id, version_number, storage_path,
    original_filename, mime_type, byte_size, checksum_sha256, created_by
  ) values (
    target_output_version_id, target_document_id, target_organization_id,
    next_version_number, target_storage_path, target_filename,
    'application/pdf', target_byte_size, target_output_checksum_sha256, auth.uid()
  );

  insert into public.document_stamp_applications (
    id, organization_id, document_id, source_version_id, output_version_id,
    source_checksum_sha256, output_checksum_sha256, placement_count, placements, created_by
  ) values (
    new_application_id, target_organization_id, target_document_id,
    source_version.id, target_output_version_id,
    source_version.checksum_sha256, target_output_checksum_sha256,
    placement_count, target_placements, auth.uid()
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'stamp.applied_to_document',
    'document_stamp_application', new_application_id,
    jsonb_build_object(
      'document_id', target_document_id,
      'source_version_id', source_version.id,
      'output_version_id', target_output_version_id,
      'source_checksum_sha256', source_version.checksum_sha256,
      'output_checksum_sha256', target_output_checksum_sha256,
      'placement_count', placement_count
    )
  );

  return query select target_output_version_id, next_version_number, new_application_id;
end;
$$;

revoke all on function public.register_stamp_application(
  uuid, uuid, uuid, uuid, text, text, bigint, text, jsonb
) from public, anon;
grant execute on function public.register_stamp_application(
  uuid, uuid, uuid, uuid, text, text, bigint, text, jsonb
) to authenticated;


     or position('/' in target_filename) > 0 or position(chr(92) in target_filename) > 0
     or target_byte_size is null or target_byte_size < 1 or target_byte_size > 52428800
     or target_output_checksum_sha256 is null
     or target_output_checksum_sha256 !~ '^[a-f0-9]{64}$'
     or target_placements is null or jsonb_typeof(target_placements) <> 'array' then
    raise exception 'Invalid stamp application payload' using errcode = '22023';
  end if;

  placement_count := jsonb_array_length(target_placements);
  if placement_count < 1 or placement_count > 30 then
    raise exception 'A stamp application must contain between 1 and 30 placements' using errcode = '22023';
  end if;

  select d.* into locked_document
  from public.documents d
  where d.id = target_document_id
    and d.organization_id = target_organization_id
    and d.status = 'active'
    and d.archived_at is null
  for update;
  if not found then
    raise exception 'The target document is unavailable' using errcode = 'P0002';
  end if;

  select v.* into source_version
  from public.document_versions v
  where v.id = target_source_version_id
    and v.document_id = target_document_id
    and v.organization_id = target_organization_id
    and v.mime_type = 'application/pdf'
    and v.checksum_sha256 ~ '^[a-f0-9]{64}$'
  for share;
  if not found then
    raise exception 'The source PDF version is unavailable or has no valid checksum' using errcode = '23503';
  end if;

  select v.id into latest_version_id
  from public.document_versions v
  where v.document_id = target_document_id
    and v.organization_id = target_organization_id
  order by v.version_number desc
  limit 1;
  if latest_version_id is distinct from target_source_version_id then
    raise exception 'The source version is no longer the latest document version' using errcode = '40001';
  end if;
  select coalesce(max(v.version_number), 0) + 1 into next_version_number
  from public.document_versions v
  where v.document_id = target_document_id
    and v.organization_id = target_organization_id;

  if target_storage_path <> target_organization_id::text || '/' ||
      target_document_id::text || '/' || target_output_version_id::text || '/' || target_filename
     or target_storage_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$' then
    raise exception 'Invalid private PDF storage path' using errcode = '22023';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-private-documents'
      and o.name = target_storage_path
  ) then
    raise exception 'The uploaded PDF output object was not found' using errcode = '23503';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(target_placements) as p(
      stamp_id text, stamp_name text, stamp_sha256 text,
      page_number integer, x numeric, y numeric, width numeric, height numeric, rotation integer
    )
    where p.stamp_id is null
       or p.stamp_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or p.stamp_name is null or char_length(p.stamp_name) not between 1 and 120
       or p.stamp_sha256 is null or p.stamp_sha256 !~ '^[a-f0-9]{64}$'
       or p.page_number is null or p.page_number < 1 or p.page_number > 1000
       or p.x is null or p.y is null or p.width is null or p.height is null
       or p.x < 0 or p.y < 0 or p.width <= 0 or p.height <= 0
       or p.x + p.width > 1 or p.y + p.height > 1
       or p.rotation is null or p.rotation < 0 or p.rotation > 359
  ) then
    raise exception 'One or more stamp placements are invalid' using errcode = '22023';
  end if;

  select count(distinct p.stamp_id) into distinct_stamp_count
  from jsonb_to_recordset(target_placements) as p(stamp_id text);
  if distinct_stamp_count < 1 then
    raise exception 'At least one registered stamp asset is required' using errcode = '22023';
  end if;

  perform 1
  from public.stamp_assets s
  where s.organization_id = target_organization_id
    and s.id in (
      select p.stamp_id::uuid
      from jsonb_to_recordset(target_placements) as p(stamp_id text)
    )
    and s.archived_at is null
  order by s.id
  for share;
  if (
    select count(*) from public.stamp_assets s
    where s.organization_id = target_organization_id
      and s.id in (
        select p.stamp_id::uuid
        from jsonb_to_recordset(target_placements) as p(stamp_id text)
      )
      and s.archived_at is null
  ) <> distinct_stamp_count then
    raise exception 'A referenced stamp is archived or belongs to another organization' using errcode = '23503';
  end if;

  insert into public.document_versions (
    id, document_id, organization_id, version_number, storage_path,
    original_filename, mime_type, byte_size, checksum_sha256, created_by
  ) values (
    target_output_version_id, target_document_id, target_organization_id,
    next_version_number, target_storage_path, target_filename,
    'application/pdf', target_byte_size, target_output_checksum_sha256, auth.uid()
  );

  insert into public.document_stamp_applications (
    id, organization_id, document_id, source_version_id, output_version_id,
    source_checksum_sha256, output_checksum_sha256, placement_count, placements, created_by
  ) values (
    new_application_id, target_organization_id, target_document_id,
    source_version.id, target_output_version_id,
    source_version.checksum_sha256, target_output_checksum_sha256,
    placement_count, target_placements, auth.uid()
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'stamp.applied_to_document',
    'document_stamp_application', new_application_id,
    jsonb_build_object(
      'document_id', target_document_id,
      'source_version_id', source_version.id,
      'output_version_id', target_output_version_id,
      'source_checksum_sha256', source_version.checksum_sha256,
      'output_checksum_sha256', target_output_checksum_sha256,
      'placement_count', placement_count
    )
  );

  return query select target_output_version_id, next_version_number, new_application_id;
end;
$$;

revoke all on function public.register_stamp_application(
  uuid, uuid, uuid, uuid, text, text, bigint, text, jsonb
) from public, anon;
grant execute on function public.register_stamp_application(
  uuid, uuid, uuid, uuid, text, text, bigint, text, jsonb
) to authenticated;

 then
    raise exception 'New stamp assets require a valid SHA-256 checksum' using errcode = '23514';
  end if;
  return new;
end;
$;
revoke all on function public.require_stamp_asset_checksum() from public;

create trigger stamp_assets_checksum_required
before insert on public.stamp_assets
for each row execute function public.require_stamp_asset_checksum();

create table public.document_stamp_applications (
  id uuid primary key,
  organization_id uuid not null,
  document_id uuid not null,
  source_version_id uuid not null,
  output_version_id uuid not null,
  source_checksum_sha256 text not null,
  output_checksum_sha256 text not null,
  placement_count integer not null,
  placements jsonb not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint document_stamp_applications_document_fk
    foreign key (document_id, organization_id)
    references public.documents(id, organization_id) on delete restrict,
  constraint document_stamp_applications_source_fk
    foreign key (source_version_id, organization_id)
    references public.document_versions(id, organization_id) on delete restrict,
  constraint document_stamp_applications_output_fk
    foreign key (output_version_id, organization_id)
    references public.document_versions(id, organization_id) on delete restrict,
  constraint document_stamp_applications_output_unique unique (output_version_id),
  constraint document_stamp_applications_source_checksum check (source_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint document_stamp_applications_output_checksum check (output_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint document_stamp_applications_count check (placement_count between 1 and 30),
  constraint document_stamp_applications_placements check (
    jsonb_typeof(placements) = 'array'
    and jsonb_array_length(placements) = placement_count
  )
);

create index document_stamp_applications_document_idx
  on public.document_stamp_applications (organization_id, document_id, created_at desc);

alter table public.document_stamp_applications enable row level security;
grant select on public.document_stamp_applications to authenticated;

create policy document_stamp_applications_select_members
on public.document_stamp_applications for select to authenticated
using (
  public.is_org_member(organization_id)
  and exists (
    select 1 from public.documents d
    where d.id = document_stamp_applications.document_id
      and d.organization_id = document_stamp_applications.organization_id
  )
);

create or replace function public.guard_document_stamp_application_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Stamp application evidence is immutable' using errcode = '23514';
end;
$$;
revoke all on function public.guard_document_stamp_application_immutable() from public;

create trigger document_stamp_applications_immutable
before update or delete on public.document_stamp_applications
for each row execute function public.guard_document_stamp_application_immutable();

create or replace function public.register_stamp_application(
  target_organization_id uuid,
  target_document_id uuid,
  target_source_version_id uuid,
  target_output_version_id uuid,
  target_storage_path text,
  target_filename text,
  target_byte_size bigint,
  target_output_checksum_sha256 text,
  target_placements jsonb
)
returns table (version_id uuid, version_number integer, application_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  locked_document public.documents%rowtype;
  source_version public.document_versions%rowtype;
  latest_version_id uuid;
  next_version_number integer;
  new_application_id uuid := gen_random_uuid();
  placement_count integer;
  distinct_stamp_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to apply stamps' using errcode = '42501';
  end if;
  if target_output_version_id is null
     or target_output_version_id = target_source_version_id
     or target_filename is null
     or char_length(target_filename) not between 1 and 255
     or position('/' in target_filename) > 0 or position(chr(92) in target_filename) > 0
     or target_byte_size is null or target_byte_size < 1 or target_byte_size > 52428800
     or target_output_checksum_sha256 is null
     or target_output_checksum_sha256 !~ '^[a-f0-9]{64}$'
     or target_placements is null or jsonb_typeof(target_placements) <> 'array' then
    raise exception 'Invalid stamp application payload' using errcode = '22023';
  end if;

  placement_count := jsonb_array_length(target_placements);
  if placement_count < 1 or placement_count > 30 then
    raise exception 'A stamp application must contain between 1 and 30 placements' using errcode = '22023';
  end if;

  select d.* into locked_document
  from public.documents d
  where d.id = target_document_id
    and d.organization_id = target_organization_id
    and d.status = 'active'
    and d.archived_at is null
  for update;
  if not found then
    raise exception 'The target document is unavailable' using errcode = 'P0002';
  end if;

  select v.* into source_version
  from public.document_versions v
  where v.id = target_source_version_id
    and v.document_id = target_document_id
    and v.organization_id = target_organization_id
    and v.mime_type = 'application/pdf'
    and v.checksum_sha256 ~ '^[a-f0-9]{64}$'
  for share;
  if not found then
    raise exception 'The source PDF version is unavailable or has no valid checksum' using errcode = '23503';
  end if;

  select v.id into latest_version_id
  from public.document_versions v
  where v.document_id = target_document_id
    and v.organization_id = target_organization_id
  order by v.version_number desc
  limit 1;
  if latest_version_id is distinct from target_source_version_id then
    raise exception 'The source version is no longer the latest document version' using errcode = '40001';
  end if;
  select coalesce(max(v.version_number), 0) + 1 into next_version_number
  from public.document_versions v
  where v.document_id = target_document_id
    and v.organization_id = target_organization_id;

  if target_storage_path <> target_organization_id::text || '/' ||
      target_document_id::text || '/' || target_output_version_id::text || '/' || target_filename
     or target_storage_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$' then
    raise exception 'Invalid private PDF storage path' using errcode = '22023';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-private-documents'
      and o.name = target_storage_path
  ) then
    raise exception 'The uploaded PDF output object was not found' using errcode = '23503';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(target_placements) as p(
      stamp_id text, stamp_name text, stamp_sha256 text,
      page_number integer, x numeric, y numeric, width numeric, height numeric, rotation integer
    )
    where p.stamp_id is null
       or p.stamp_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or p.stamp_name is null or char_length(p.stamp_name) not between 1 and 120
       or p.stamp_sha256 is null or p.stamp_sha256 !~ '^[a-f0-9]{64}$'
       or p.page_number is null or p.page_number < 1 or p.page_number > 1000
       or p.x is null or p.y is null or p.width is null or p.height is null
       or p.x < 0 or p.y < 0 or p.width <= 0 or p.height <= 0
       or p.x + p.width > 1 or p.y + p.height > 1
       or p.rotation is null or p.rotation < 0 or p.rotation > 359
  ) then
    raise exception 'One or more stamp placements are invalid' using errcode = '22023';
  end if;

  select count(distinct p.stamp_id) into distinct_stamp_count
  from jsonb_to_recordset(target_placements) as p(stamp_id text);
  if distinct_stamp_count < 1 then
    raise exception 'At least one registered stamp asset is required' using errcode = '22023';
  end if;

  perform 1
  from public.stamp_assets s
  where s.organization_id = target_organization_id
    and s.id in (
      select p.stamp_id::uuid
      from jsonb_to_recordset(target_placements) as p(stamp_id text)
    )
    and s.archived_at is null
  order by s.id
  for share;
  if (
    select count(*) from public.stamp_assets s
    where s.organization_id = target_organization_id
      and s.id in (
        select p.stamp_id::uuid
        from jsonb_to_recordset(target_placements) as p(stamp_id text)
      )
      and s.archived_at is null
  ) <> distinct_stamp_count then
    raise exception 'A referenced stamp is archived or belongs to another organization' using errcode = '23503';
  end if;

  insert into public.document_versions (
    id, document_id, organization_id, version_number, storage_path,
    original_filename, mime_type, byte_size, checksum_sha256, created_by
  ) values (
    target_output_version_id, target_document_id, target_organization_id,
    next_version_number, target_storage_path, target_filename,
    'application/pdf', target_byte_size, target_output_checksum_sha256, auth.uid()
  );

  insert into public.document_stamp_applications (
    id, organization_id, document_id, source_version_id, output_version_id,
    source_checksum_sha256, output_checksum_sha256, placement_count, placements, created_by
  ) values (
    new_application_id, target_organization_id, target_document_id,
    source_version.id, target_output_version_id,
    source_version.checksum_sha256, target_output_checksum_sha256,
    placement_count, target_placements, auth.uid()
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'stamp.applied_to_document',
    'document_stamp_application', new_application_id,
    jsonb_build_object(
      'document_id', target_document_id,
      'source_version_id', source_version.id,
      'output_version_id', target_output_version_id,
      'source_checksum_sha256', source_version.checksum_sha256,
      'output_checksum_sha256', target_output_checksum_sha256,
      'placement_count', placement_count
    )
  );

  return query select target_output_version_id, next_version_number, new_application_id;
end;
$$;

revoke all on function public.register_stamp_application(
  uuid, uuid, uuid, uuid, text, text, bigint, text, jsonb
) from public, anon;
grant execute on function public.register_stamp_application(
  uuid, uuid, uuid, uuid, text, text, bigint, text, jsonb
) to authenticated;

