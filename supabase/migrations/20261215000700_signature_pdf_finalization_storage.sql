-- Immutable records for completed, rendered Pactora Sign PDFs.
-- Rendering happens in the server; Storage bytes are private and never client-writable.

create table public.signature_pdf_finalizations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  signature_request_id uuid not null,
  document_id uuid not null,
  document_version_id uuid not null,
  attempt_number integer not null check (attempt_number between 1 and 1000),
  source_document_sha256 text not null check (source_document_sha256 ~ '^[a-f0-9]{64}$'),
  storage_path text not null unique,
  status text not null default 'upload_pending'
    check (status in ('upload_pending','ready','failed')),
  final_pdf_sha256 text,
  evidence_sha256 text,
  byte_size bigint,
  page_count integer,
  placed_graphic_count integer,
  failure_code text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  constraint signature_pdf_finalizations_request_fk
    foreign key (signature_request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  constraint signature_pdf_finalizations_document_fk
    foreign key (document_id, organization_id)
    references public.documents(id, organization_id) on delete restrict,
  constraint signature_pdf_finalizations_version_fk
    foreign key (document_version_id, document_id, organization_id)
    references public.document_versions(id, document_id, organization_id) on delete restrict,
  constraint signature_pdf_finalizations_storage_path_shape check (
    storage_path = organization_id::text || '/' || document_id::text || '/'
      || signature_request_id::text || '/' || id::text || '.pdf'
  ),
  constraint signature_pdf_finalizations_ready_fields check (
    (status = 'ready'
      and final_pdf_sha256 is not null and final_pdf_sha256 ~ '^[a-f0-9]{64}
    or
    (status = 'upload_pending'
      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code is null)
    or
    (status = 'failed'
      and failure_code is not null and failure_code ~ '^[a-z0-9_]{1,64}
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null)
  ),
  unique (signature_request_id, organization_id, attempt_number)
);

create unique index signature_pdf_finalizations_one_ready_per_request
  on public.signature_pdf_finalizations(signature_request_id, organization_id)
  where status = 'ready';

create index signature_pdf_finalizations_org_request_idx
  on public.signature_pdf_finalizations(organization_id, signature_request_id, created_at desc);

alter table public.signature_pdf_finalizations enable row level security;
revoke all on public.signature_pdf_finalizations from anon, authenticated;
grant select on public.signature_pdf_finalizations to authenticated;

create policy signature_pdf_finalizations_select_managers
on public.signature_pdf_finalizations for select to authenticated
using (public.can_manage_org(organization_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pactora-finalized-signatures',
  'pactora-finalized-signatures',
  false,
  52428800,
  array['application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy pactora_finalized_signatures_select
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-finalized-signatures'
  and exists (
    select 1 from public.signature_pdf_finalizations f
    where f.storage_path = storage.objects.name
      and f.status = 'ready'
      and public.can_manage_org(f.organization_id)
  )
);

create or replace function public.reserve_signature_pdf_finalization(
  target_request_id uuid,
  expected_source_sha256 text
)
returns table(finalization_id uuid, storage_path text, attempt_number integer)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  pending_row public.signature_pdf_finalizations%rowtype;
  next_attempt integer;
  new_id uuid;
  new_path text;
  signer_total integer;
  placement_total integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into request_row
  from public.signature_requests
  where id = target_request_id
  for update;

  if not found or not public.can_manage_org(request_row.organization_id) then
    raise exception 'Signature request is unavailable' using errcode = '42501';
  end if;

  if request_row.status <> 'completed'
     or request_row.completed_at is null
     or expected_source_sha256 is null
     or expected_source_sha256 !~ '^[a-f0-9]{64}$'
     or expected_source_sha256 <> request_row.document_sha256 then
    raise exception 'Only the exact completed source version can be finalized' using errcode = '23514';
  end if;

  select count(*) into signer_total
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and s.status = 'signed'
    and s.consented_at is not null
    and s.consent_version is not null
    and s.signed_at is not null
    and s.typed_signature_name is not null;

  if signer_total = 0 or signer_total <> (
    select count(*) from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
  ) then
    raise exception 'Every signer must have complete consent and signature evidence' using errcode = '23514';
  end if;

  select count(*) into placement_total
  from public.signature_placements p
  where p.signature_request_id = request_row.id
    and p.organization_id = request_row.organization_id;

  if placement_total = 0 or exists (
    select 1 from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
      and not exists (
        select 1 from public.signature_placements p
        where p.signature_request_id = s.signature_request_id
          and p.organization_id = s.organization_id
          and p.signer_id = s.id
          and p.placement_kind = 'signature'
          and p.required
      )
  ) then
    raise exception 'Every signer must have a required signature placement' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.signature_pdf_finalizations f
    where f.signature_request_id = request_row.id
      and f.organization_id = request_row.organization_id
      and f.status = 'ready'
  ) then
    raise exception 'This signature request already has a finalized PDF' using errcode = '55000';
  end if;

  select * into pending_row
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id
    and f.status = 'upload_pending'
  order by f.attempt_number desc
  limit 1
  for update;

  if found then
    return query select pending_row.id, pending_row.storage_path, pending_row.attempt_number;
    return;
  end if;

  select coalesce(max(f.attempt_number), 0) + 1 into next_attempt
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id;

  if next_attempt > 1000 then
    raise exception 'Finalization retry limit reached' using errcode = '54000';
  end if;

  new_id := gen_random_uuid();
  new_path := request_row.organization_id::text || '/' || request_row.document_id::text
    || '/' || request_row.id::text || '/' || new_id::text || '.pdf';

  insert into public.signature_pdf_finalizations(
    id, organization_id, signature_request_id, document_id, document_version_id,
    attempt_number, source_document_sha256, storage_path, created_by
  ) values (
    new_id, request_row.organization_id, request_row.id, request_row.document_id,
    request_row.document_version_id, next_attempt, request_row.document_sha256, new_path, actor_id
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_pdf.finalization_reserved',
    'signature_request', request_row.id,
    jsonb_build_object('finalization_id', new_id, 'attempt_number', next_attempt)
  );

  return query select new_id, new_path, next_attempt;
end;
$$;

create or replace function public.complete_signature_pdf_finalization(
  target_finalization_id uuid,
  target_final_pdf_sha256 text,
  target_evidence_sha256 text,
  target_byte_size bigint,
  target_page_count integer,
  target_placed_graphic_count integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
  actual_placement_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;

  if finalization_row.status = 'ready'
     and finalization_row.final_pdf_sha256 = target_final_pdf_sha256
     and finalization_row.evidence_sha256 = target_evidence_sha256 then
    return;
  end if;

  if finalization_row.status <> 'upload_pending'
     or target_final_pdf_sha256 is null or target_final_pdf_sha256 !~ '^[a-f0-9]{64}$'
     or target_evidence_sha256 is null or target_evidence_sha256 !~ '^[a-f0-9]{64}$'
     or target_byte_size not between 1 and 52428800
     or target_page_count not between 1 and 1000
     or target_placed_graphic_count not between 1 and 100 then
    raise exception 'Final PDF metadata is invalid or the attempt is not pending' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.signature_requests r
    where r.id = finalization_row.signature_request_id
      and r.organization_id = finalization_row.organization_id
      and r.status = 'completed'
      and r.document_sha256 = finalization_row.source_document_sha256
  ) then
    raise exception 'The signing request is no longer eligible for finalization' using errcode = '23514';
  end if;

  select count(*) into actual_placement_count
  from public.signature_placements p
  where p.signature_request_id = finalization_row.signature_request_id
    and p.organization_id = finalization_row.organization_id;

  if actual_placement_count <> target_placed_graphic_count then
    raise exception 'Final PDF placement count does not match the frozen placement set' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.signature_signers s
    where s.signature_request_id = finalization_row.signature_request_id
      and s.organization_id = finalization_row.organization_id
      and (s.status <> 'signed' or s.consented_at is null
        or s.consent_version is null or s.signed_at is null
        or s.typed_signature_name is null)
  ) then
    raise exception 'Signer evidence changed or is incomplete' using errcode = '23514';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-finalized-signatures'
      and o.name = finalization_row.storage_path
  ) then
    raise exception 'The finalized PDF object is missing from private Storage' using errcode = 'P0002';
  end if;

  update public.signature_pdf_finalizations
  set status = 'ready',
      final_pdf_sha256 = target_final_pdf_sha256,
      evidence_sha256 = target_evidence_sha256,
      byte_size = target_byte_size,
      page_count = target_page_count,
      placed_graphic_count = target_placed_graphic_count,
      ready_at = now()
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalized',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object(
      'signature_request_id', finalization_row.signature_request_id,
      'source_document_sha256', finalization_row.source_document_sha256,
      'final_pdf_sha256', target_final_pdf_sha256,
      'evidence_sha256', target_evidence_sha256,
      'byte_size', target_byte_size,
      'page_count', target_page_count,
      'placed_graphic_count', target_placed_graphic_count
    )
  );
end;
$$;

create or replace function public.fail_signature_pdf_finalization(
  target_finalization_id uuid,
  target_failure_code text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_failure_code is null or target_failure_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'A safe failure code is required' using errcode = '22023';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;
  if finalization_row.status = 'failed' then
    return;
  end if;
  if finalization_row.status <> 'upload_pending' then
    raise exception 'Only a pending finalization can be marked failed' using errcode = '55000';
  end if;

  update public.signature_pdf_finalizations
  set status = 'failed', failure_code = target_failure_code
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalization_failed',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object('signature_request_id', finalization_row.signature_request_id,
      'failure_code', target_failure_code)
  );
end;
$$;

revoke all on function public.reserve_signature_pdf_finalization(uuid, text) from public;
revoke all on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) from public;
revoke all on function public.fail_signature_pdf_finalization(uuid, text) from public;
grant execute on function public.reserve_signature_pdf_finalization(uuid, text) to authenticated;
grant execute on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) to authenticated;
grant execute on function public.fail_signature_pdf_finalization(uuid, text) to authenticated;

      and evidence_sha256 is not null and evidence_sha256 ~ '^[a-f0-9]{64}
    or
    (status = 'upload_pending'
      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code is null)
    or
    (status = 'failed'
      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code ~ '^[a-z0-9_]{1,64}$')
  ),
  unique (signature_request_id, organization_id, attempt_number)
);

create unique index signature_pdf_finalizations_one_ready_per_request
  on public.signature_pdf_finalizations(signature_request_id, organization_id)
  where status = 'ready';

create index signature_pdf_finalizations_org_request_idx
  on public.signature_pdf_finalizations(organization_id, signature_request_id, created_at desc);

alter table public.signature_pdf_finalizations enable row level security;
revoke all on public.signature_pdf_finalizations from anon, authenticated;
grant select on public.signature_pdf_finalizations to authenticated;

create policy signature_pdf_finalizations_select_managers
on public.signature_pdf_finalizations for select to authenticated
using (public.can_manage_org(organization_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pactora-finalized-signatures',
  'pactora-finalized-signatures',
  false,
  52428800,
  array['application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy pactora_finalized_signatures_select
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-finalized-signatures'
  and exists (
    select 1 from public.signature_pdf_finalizations f
    where f.storage_path = storage.objects.name
      and f.status = 'ready'
      and public.can_manage_org(f.organization_id)
  )
);

create or replace function public.reserve_signature_pdf_finalization(
  target_request_id uuid,
  expected_source_sha256 text
)
returns table(finalization_id uuid, storage_path text, attempt_number integer)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  pending_row public.signature_pdf_finalizations%rowtype;
  next_attempt integer;
  new_id uuid;
  new_path text;
  signer_total integer;
  placement_total integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into request_row
  from public.signature_requests
  where id = target_request_id
  for update;

  if not found or not public.can_manage_org(request_row.organization_id) then
    raise exception 'Signature request is unavailable' using errcode = '42501';
  end if;

  if request_row.status <> 'completed'
     or request_row.completed_at is null
     or expected_source_sha256 is null
     or expected_source_sha256 !~ '^[a-f0-9]{64}$'
     or expected_source_sha256 <> request_row.document_sha256 then
    raise exception 'Only the exact completed source version can be finalized' using errcode = '23514';
  end if;

  select count(*) into signer_total
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and s.status = 'signed'
    and s.consented_at is not null
    and s.consent_version is not null
    and s.signed_at is not null
    and s.typed_signature_name is not null;

  if signer_total = 0 or signer_total <> (
    select count(*) from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
  ) then
    raise exception 'Every signer must have complete consent and signature evidence' using errcode = '23514';
  end if;

  select count(*) into placement_total
  from public.signature_placements p
  where p.signature_request_id = request_row.id
    and p.organization_id = request_row.organization_id;

  if placement_total = 0 or exists (
    select 1 from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
      and not exists (
        select 1 from public.signature_placements p
        where p.signature_request_id = s.signature_request_id
          and p.organization_id = s.organization_id
          and p.signer_id = s.id
          and p.placement_kind = 'signature'
          and p.required
      )
  ) then
    raise exception 'Every signer must have a required signature placement' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.signature_pdf_finalizations f
    where f.signature_request_id = request_row.id
      and f.organization_id = request_row.organization_id
      and f.status = 'ready'
  ) then
    raise exception 'This signature request already has a finalized PDF' using errcode = '55000';
  end if;

  select * into pending_row
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id
    and f.status = 'upload_pending'
  order by f.attempt_number desc
  limit 1
  for update;

  if found then
    return query select pending_row.id, pending_row.storage_path, pending_row.attempt_number;
    return;
  end if;

  select coalesce(max(f.attempt_number), 0) + 1 into next_attempt
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id;

  if next_attempt > 1000 then
    raise exception 'Finalization retry limit reached' using errcode = '54000';
  end if;

  new_id := gen_random_uuid();
  new_path := request_row.organization_id::text || '/' || request_row.document_id::text
    || '/' || request_row.id::text || '/' || new_id::text || '.pdf';

  insert into public.signature_pdf_finalizations(
    id, organization_id, signature_request_id, document_id, document_version_id,
    attempt_number, source_document_sha256, storage_path, created_by
  ) values (
    new_id, request_row.organization_id, request_row.id, request_row.document_id,
    request_row.document_version_id, next_attempt, request_row.document_sha256, new_path, actor_id
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_pdf.finalization_reserved',
    'signature_request', request_row.id,
    jsonb_build_object('finalization_id', new_id, 'attempt_number', next_attempt)
  );

  return query select new_id, new_path, next_attempt;
end;
$$;

create or replace function public.complete_signature_pdf_finalization(
  target_finalization_id uuid,
  target_final_pdf_sha256 text,
  target_evidence_sha256 text,
  target_byte_size bigint,
  target_page_count integer,
  target_placed_graphic_count integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
  actual_placement_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;

  if finalization_row.status = 'ready'
     and finalization_row.final_pdf_sha256 = target_final_pdf_sha256
     and finalization_row.evidence_sha256 = target_evidence_sha256 then
    return;
  end if;

  if finalization_row.status <> 'upload_pending'
     or target_final_pdf_sha256 is null or target_final_pdf_sha256 !~ '^[a-f0-9]{64}$'
     or target_evidence_sha256 is null or target_evidence_sha256 !~ '^[a-f0-9]{64}$'
     or target_byte_size not between 1 and 52428800
     or target_page_count not between 1 and 1000
     or target_placed_graphic_count not between 1 and 100 then
    raise exception 'Final PDF metadata is invalid or the attempt is not pending' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.signature_requests r
    where r.id = finalization_row.signature_request_id
      and r.organization_id = finalization_row.organization_id
      and r.status = 'completed'
      and r.document_sha256 = finalization_row.source_document_sha256
  ) then
    raise exception 'The signing request is no longer eligible for finalization' using errcode = '23514';
  end if;

  select count(*) into actual_placement_count
  from public.signature_placements p
  where p.signature_request_id = finalization_row.signature_request_id
    and p.organization_id = finalization_row.organization_id;

  if actual_placement_count <> target_placed_graphic_count then
    raise exception 'Final PDF placement count does not match the frozen placement set' using errcode = '23514';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-finalized-signatures'
      and o.name = finalization_row.storage_path
  ) then
    raise exception 'The finalized PDF object is missing from private Storage' using errcode = 'P0002';
  end if;

  update public.signature_pdf_finalizations
  set status = 'ready',
      final_pdf_sha256 = target_final_pdf_sha256,
      evidence_sha256 = target_evidence_sha256,
      byte_size = target_byte_size,
      page_count = target_page_count,
      placed_graphic_count = target_placed_graphic_count,
      ready_at = now()
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalized',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object(
      'signature_request_id', finalization_row.signature_request_id,
      'source_document_sha256', finalization_row.source_document_sha256,
      'final_pdf_sha256', target_final_pdf_sha256,
      'evidence_sha256', target_evidence_sha256,
      'byte_size', target_byte_size,
      'page_count', target_page_count,
      'placed_graphic_count', target_placed_graphic_count
    )
  );
end;
$$;

create or replace function public.fail_signature_pdf_finalization(
  target_finalization_id uuid,
  target_failure_code text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_failure_code is null or target_failure_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'A safe failure code is required' using errcode = '22023';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;
  if finalization_row.status = 'failed' then
    return;
  end if;
  if finalization_row.status <> 'upload_pending' then
    raise exception 'Only a pending finalization can be marked failed' using errcode = '55000';
  end if;

  update public.signature_pdf_finalizations
  set status = 'failed', failure_code = target_failure_code
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalization_failed',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object('signature_request_id', finalization_row.signature_request_id,
      'failure_code', target_failure_code)
  );
end;
$$;

revoke all on function public.reserve_signature_pdf_finalization(uuid, text) from public;
revoke all on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) from public;
revoke all on function public.fail_signature_pdf_finalization(uuid, text) from public;
grant execute on function public.reserve_signature_pdf_finalization(uuid, text) to authenticated;
grant execute on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) to authenticated;
grant execute on function public.fail_signature_pdf_finalization(uuid, text) to authenticated;

      and byte_size is not null and byte_size between 1 and 52428800
      and page_count is not null and page_count between 1 and 1000
      and placed_graphic_count is not null and placed_graphic_count between 1 and 100
      and ready_at is not null
      and failure_code is null)
    or
    (status = 'upload_pending'
      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code is null)
    or
    (status = 'failed'
      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code ~ '^[a-z0-9_]{1,64}$')
  ),
  unique (signature_request_id, organization_id, attempt_number)
);

create unique index signature_pdf_finalizations_one_ready_per_request
  on public.signature_pdf_finalizations(signature_request_id, organization_id)
  where status = 'ready';

create index signature_pdf_finalizations_org_request_idx
  on public.signature_pdf_finalizations(organization_id, signature_request_id, created_at desc);

alter table public.signature_pdf_finalizations enable row level security;
revoke all on public.signature_pdf_finalizations from anon, authenticated;
grant select on public.signature_pdf_finalizations to authenticated;

create policy signature_pdf_finalizations_select_managers
on public.signature_pdf_finalizations for select to authenticated
using (public.can_manage_org(organization_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pactora-finalized-signatures',
  'pactora-finalized-signatures',
  false,
  52428800,
  array['application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy pactora_finalized_signatures_select
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-finalized-signatures'
  and exists (
    select 1 from public.signature_pdf_finalizations f
    where f.storage_path = storage.objects.name
      and f.status = 'ready'
      and public.can_manage_org(f.organization_id)
  )
);

create or replace function public.reserve_signature_pdf_finalization(
  target_request_id uuid,
  expected_source_sha256 text
)
returns table(finalization_id uuid, storage_path text, attempt_number integer)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  pending_row public.signature_pdf_finalizations%rowtype;
  next_attempt integer;
  new_id uuid;
  new_path text;
  signer_total integer;
  placement_total integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into request_row
  from public.signature_requests
  where id = target_request_id
  for update;

  if not found or not public.can_manage_org(request_row.organization_id) then
    raise exception 'Signature request is unavailable' using errcode = '42501';
  end if;

  if request_row.status <> 'completed'
     or request_row.completed_at is null
     or expected_source_sha256 is null
     or expected_source_sha256 !~ '^[a-f0-9]{64}$'
     or expected_source_sha256 <> request_row.document_sha256 then
    raise exception 'Only the exact completed source version can be finalized' using errcode = '23514';
  end if;

  select count(*) into signer_total
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and s.status = 'signed'
    and s.consented_at is not null
    and s.consent_version is not null
    and s.signed_at is not null
    and s.typed_signature_name is not null;

  if signer_total = 0 or signer_total <> (
    select count(*) from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
  ) then
    raise exception 'Every signer must have complete consent and signature evidence' using errcode = '23514';
  end if;

  select count(*) into placement_total
  from public.signature_placements p
  where p.signature_request_id = request_row.id
    and p.organization_id = request_row.organization_id;

  if placement_total = 0 or exists (
    select 1 from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
      and not exists (
        select 1 from public.signature_placements p
        where p.signature_request_id = s.signature_request_id
          and p.organization_id = s.organization_id
          and p.signer_id = s.id
          and p.placement_kind = 'signature'
          and p.required
      )
  ) then
    raise exception 'Every signer must have a required signature placement' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.signature_pdf_finalizations f
    where f.signature_request_id = request_row.id
      and f.organization_id = request_row.organization_id
      and f.status = 'ready'
  ) then
    raise exception 'This signature request already has a finalized PDF' using errcode = '55000';
  end if;

  select * into pending_row
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id
    and f.status = 'upload_pending'
  order by f.attempt_number desc
  limit 1
  for update;

  if found then
    return query select pending_row.id, pending_row.storage_path, pending_row.attempt_number;
    return;
  end if;

  select coalesce(max(f.attempt_number), 0) + 1 into next_attempt
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id;

  if next_attempt > 1000 then
    raise exception 'Finalization retry limit reached' using errcode = '54000';
  end if;

  new_id := gen_random_uuid();
  new_path := request_row.organization_id::text || '/' || request_row.document_id::text
    || '/' || request_row.id::text || '/' || new_id::text || '.pdf';

  insert into public.signature_pdf_finalizations(
    id, organization_id, signature_request_id, document_id, document_version_id,
    attempt_number, source_document_sha256, storage_path, created_by
  ) values (
    new_id, request_row.organization_id, request_row.id, request_row.document_id,
    request_row.document_version_id, next_attempt, request_row.document_sha256, new_path, actor_id
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_pdf.finalization_reserved',
    'signature_request', request_row.id,
    jsonb_build_object('finalization_id', new_id, 'attempt_number', next_attempt)
  );

  return query select new_id, new_path, next_attempt;
end;
$$;

create or replace function public.complete_signature_pdf_finalization(
  target_finalization_id uuid,
  target_final_pdf_sha256 text,
  target_evidence_sha256 text,
  target_byte_size bigint,
  target_page_count integer,
  target_placed_graphic_count integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
  actual_placement_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;

  if finalization_row.status = 'ready'
     and finalization_row.final_pdf_sha256 = target_final_pdf_sha256
     and finalization_row.evidence_sha256 = target_evidence_sha256 then
    return;
  end if;

  if finalization_row.status <> 'upload_pending'
     or target_final_pdf_sha256 is null or target_final_pdf_sha256 !~ '^[a-f0-9]{64}$'
     or target_evidence_sha256 is null or target_evidence_sha256 !~ '^[a-f0-9]{64}$'
     or target_byte_size not between 1 and 52428800
     or target_page_count not between 1 and 1000
     or target_placed_graphic_count not between 1 and 100 then
    raise exception 'Final PDF metadata is invalid or the attempt is not pending' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.signature_requests r
    where r.id = finalization_row.signature_request_id
      and r.organization_id = finalization_row.organization_id
      and r.status = 'completed'
      and r.document_sha256 = finalization_row.source_document_sha256
  ) then
    raise exception 'The signing request is no longer eligible for finalization' using errcode = '23514';
  end if;

  select count(*) into actual_placement_count
  from public.signature_placements p
  where p.signature_request_id = finalization_row.signature_request_id
    and p.organization_id = finalization_row.organization_id;

  if actual_placement_count <> target_placed_graphic_count then
    raise exception 'Final PDF placement count does not match the frozen placement set' using errcode = '23514';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-finalized-signatures'
      and o.name = finalization_row.storage_path
  ) then
    raise exception 'The finalized PDF object is missing from private Storage' using errcode = 'P0002';
  end if;

  update public.signature_pdf_finalizations
  set status = 'ready',
      final_pdf_sha256 = target_final_pdf_sha256,
      evidence_sha256 = target_evidence_sha256,
      byte_size = target_byte_size,
      page_count = target_page_count,
      placed_graphic_count = target_placed_graphic_count,
      ready_at = now()
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalized',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object(
      'signature_request_id', finalization_row.signature_request_id,
      'source_document_sha256', finalization_row.source_document_sha256,
      'final_pdf_sha256', target_final_pdf_sha256,
      'evidence_sha256', target_evidence_sha256,
      'byte_size', target_byte_size,
      'page_count', target_page_count,
      'placed_graphic_count', target_placed_graphic_count
    )
  );
end;
$$;

create or replace function public.fail_signature_pdf_finalization(
  target_finalization_id uuid,
  target_failure_code text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_failure_code is null or target_failure_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'A safe failure code is required' using errcode = '22023';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;
  if finalization_row.status = 'failed' then
    return;
  end if;
  if finalization_row.status <> 'upload_pending' then
    raise exception 'Only a pending finalization can be marked failed' using errcode = '55000';
  end if;

  update public.signature_pdf_finalizations
  set status = 'failed', failure_code = target_failure_code
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalization_failed',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object('signature_request_id', finalization_row.signature_request_id,
      'failure_code', target_failure_code)
  );
end;
$$;

revoke all on function public.reserve_signature_pdf_finalization(uuid, text) from public;
revoke all on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) from public;
revoke all on function public.fail_signature_pdf_finalization(uuid, text) from public;
grant execute on function public.reserve_signature_pdf_finalization(uuid, text) to authenticated;
grant execute on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) to authenticated;
grant execute on function public.fail_signature_pdf_finalization(uuid, text) to authenticated;

      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code ~ '^[a-z0-9_]{1,64}$')
  ),
  unique (signature_request_id, organization_id, attempt_number)
);

create unique index signature_pdf_finalizations_one_ready_per_request
  on public.signature_pdf_finalizations(signature_request_id, organization_id)
  where status = 'ready';

create index signature_pdf_finalizations_org_request_idx
  on public.signature_pdf_finalizations(organization_id, signature_request_id, created_at desc);

alter table public.signature_pdf_finalizations enable row level security;
revoke all on public.signature_pdf_finalizations from anon, authenticated;
grant select on public.signature_pdf_finalizations to authenticated;

create policy signature_pdf_finalizations_select_managers
on public.signature_pdf_finalizations for select to authenticated
using (public.can_manage_org(organization_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pactora-finalized-signatures',
  'pactora-finalized-signatures',
  false,
  52428800,
  array['application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy pactora_finalized_signatures_select
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-finalized-signatures'
  and exists (
    select 1 from public.signature_pdf_finalizations f
    where f.storage_path = storage.objects.name
      and f.status = 'ready'
      and public.can_manage_org(f.organization_id)
  )
);

create or replace function public.reserve_signature_pdf_finalization(
  target_request_id uuid,
  expected_source_sha256 text
)
returns table(finalization_id uuid, storage_path text, attempt_number integer)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  pending_row public.signature_pdf_finalizations%rowtype;
  next_attempt integer;
  new_id uuid;
  new_path text;
  signer_total integer;
  placement_total integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into request_row
  from public.signature_requests
  where id = target_request_id
  for update;

  if not found or not public.can_manage_org(request_row.organization_id) then
    raise exception 'Signature request is unavailable' using errcode = '42501';
  end if;

  if request_row.status <> 'completed'
     or request_row.completed_at is null
     or expected_source_sha256 is null
     or expected_source_sha256 !~ '^[a-f0-9]{64}$'
     or expected_source_sha256 <> request_row.document_sha256 then
    raise exception 'Only the exact completed source version can be finalized' using errcode = '23514';
  end if;

  select count(*) into signer_total
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and s.status = 'signed'
    and s.consented_at is not null
    and s.consent_version is not null
    and s.signed_at is not null
    and s.typed_signature_name is not null;

  if signer_total = 0 or signer_total <> (
    select count(*) from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
  ) then
    raise exception 'Every signer must have complete consent and signature evidence' using errcode = '23514';
  end if;

  select count(*) into placement_total
  from public.signature_placements p
  where p.signature_request_id = request_row.id
    and p.organization_id = request_row.organization_id;

  if placement_total = 0 or exists (
    select 1 from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
      and not exists (
        select 1 from public.signature_placements p
        where p.signature_request_id = s.signature_request_id
          and p.organization_id = s.organization_id
          and p.signer_id = s.id
          and p.placement_kind = 'signature'
          and p.required
      )
  ) then
    raise exception 'Every signer must have a required signature placement' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.signature_pdf_finalizations f
    where f.signature_request_id = request_row.id
      and f.organization_id = request_row.organization_id
      and f.status = 'ready'
  ) then
    raise exception 'This signature request already has a finalized PDF' using errcode = '55000';
  end if;

  select * into pending_row
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id
    and f.status = 'upload_pending'
  order by f.attempt_number desc
  limit 1
  for update;

  if found then
    return query select pending_row.id, pending_row.storage_path, pending_row.attempt_number;
    return;
  end if;

  select coalesce(max(f.attempt_number), 0) + 1 into next_attempt
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id;

  if next_attempt > 1000 then
    raise exception 'Finalization retry limit reached' using errcode = '54000';
  end if;

  new_id := gen_random_uuid();
  new_path := request_row.organization_id::text || '/' || request_row.document_id::text
    || '/' || request_row.id::text || '/' || new_id::text || '.pdf';

  insert into public.signature_pdf_finalizations(
    id, organization_id, signature_request_id, document_id, document_version_id,
    attempt_number, source_document_sha256, storage_path, created_by
  ) values (
    new_id, request_row.organization_id, request_row.id, request_row.document_id,
    request_row.document_version_id, next_attempt, request_row.document_sha256, new_path, actor_id
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_pdf.finalization_reserved',
    'signature_request', request_row.id,
    jsonb_build_object('finalization_id', new_id, 'attempt_number', next_attempt)
  );

  return query select new_id, new_path, next_attempt;
end;
$$;

create or replace function public.complete_signature_pdf_finalization(
  target_finalization_id uuid,
  target_final_pdf_sha256 text,
  target_evidence_sha256 text,
  target_byte_size bigint,
  target_page_count integer,
  target_placed_graphic_count integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
  actual_placement_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;

  if finalization_row.status = 'ready'
     and finalization_row.final_pdf_sha256 = target_final_pdf_sha256
     and finalization_row.evidence_sha256 = target_evidence_sha256 then
    return;
  end if;

  if finalization_row.status <> 'upload_pending'
     or target_final_pdf_sha256 is null or target_final_pdf_sha256 !~ '^[a-f0-9]{64}$'
     or target_evidence_sha256 is null or target_evidence_sha256 !~ '^[a-f0-9]{64}$'
     or target_byte_size not between 1 and 52428800
     or target_page_count not between 1 and 1000
     or target_placed_graphic_count not between 1 and 100 then
    raise exception 'Final PDF metadata is invalid or the attempt is not pending' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.signature_requests r
    where r.id = finalization_row.signature_request_id
      and r.organization_id = finalization_row.organization_id
      and r.status = 'completed'
      and r.document_sha256 = finalization_row.source_document_sha256
  ) then
    raise exception 'The signing request is no longer eligible for finalization' using errcode = '23514';
  end if;

  select count(*) into actual_placement_count
  from public.signature_placements p
  where p.signature_request_id = finalization_row.signature_request_id
    and p.organization_id = finalization_row.organization_id;

  if actual_placement_count <> target_placed_graphic_count then
    raise exception 'Final PDF placement count does not match the frozen placement set' using errcode = '23514';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-finalized-signatures'
      and o.name = finalization_row.storage_path
  ) then
    raise exception 'The finalized PDF object is missing from private Storage' using errcode = 'P0002';
  end if;

  update public.signature_pdf_finalizations
  set status = 'ready',
      final_pdf_sha256 = target_final_pdf_sha256,
      evidence_sha256 = target_evidence_sha256,
      byte_size = target_byte_size,
      page_count = target_page_count,
      placed_graphic_count = target_placed_graphic_count,
      ready_at = now()
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalized',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object(
      'signature_request_id', finalization_row.signature_request_id,
      'source_document_sha256', finalization_row.source_document_sha256,
      'final_pdf_sha256', target_final_pdf_sha256,
      'evidence_sha256', target_evidence_sha256,
      'byte_size', target_byte_size,
      'page_count', target_page_count,
      'placed_graphic_count', target_placed_graphic_count
    )
  );
end;
$$;

create or replace function public.fail_signature_pdf_finalization(
  target_finalization_id uuid,
  target_failure_code text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_failure_code is null or target_failure_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'A safe failure code is required' using errcode = '22023';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;
  if finalization_row.status = 'failed' then
    return;
  end if;
  if finalization_row.status <> 'upload_pending' then
    raise exception 'Only a pending finalization can be marked failed' using errcode = '55000';
  end if;

  update public.signature_pdf_finalizations
  set status = 'failed', failure_code = target_failure_code
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalization_failed',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object('signature_request_id', finalization_row.signature_request_id,
      'failure_code', target_failure_code)
  );
end;
$$;

revoke all on function public.reserve_signature_pdf_finalization(uuid, text) from public;
revoke all on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) from public;
revoke all on function public.fail_signature_pdf_finalization(uuid, text) from public;
grant execute on function public.reserve_signature_pdf_finalization(uuid, text) to authenticated;
grant execute on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) to authenticated;
grant execute on function public.fail_signature_pdf_finalization(uuid, text) to authenticated;

      and evidence_sha256 is not null and evidence_sha256 ~ '^[a-f0-9]{64}
    or
    (status = 'upload_pending'
      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code is null)
    or
    (status = 'failed'
      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code ~ '^[a-z0-9_]{1,64}$')
  ),
  unique (signature_request_id, organization_id, attempt_number)
);

create unique index signature_pdf_finalizations_one_ready_per_request
  on public.signature_pdf_finalizations(signature_request_id, organization_id)
  where status = 'ready';

create index signature_pdf_finalizations_org_request_idx
  on public.signature_pdf_finalizations(organization_id, signature_request_id, created_at desc);

alter table public.signature_pdf_finalizations enable row level security;
revoke all on public.signature_pdf_finalizations from anon, authenticated;
grant select on public.signature_pdf_finalizations to authenticated;

create policy signature_pdf_finalizations_select_managers
on public.signature_pdf_finalizations for select to authenticated
using (public.can_manage_org(organization_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pactora-finalized-signatures',
  'pactora-finalized-signatures',
  false,
  52428800,
  array['application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy pactora_finalized_signatures_select
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-finalized-signatures'
  and exists (
    select 1 from public.signature_pdf_finalizations f
    where f.storage_path = storage.objects.name
      and f.status = 'ready'
      and public.can_manage_org(f.organization_id)
  )
);

create or replace function public.reserve_signature_pdf_finalization(
  target_request_id uuid,
  expected_source_sha256 text
)
returns table(finalization_id uuid, storage_path text, attempt_number integer)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  pending_row public.signature_pdf_finalizations%rowtype;
  next_attempt integer;
  new_id uuid;
  new_path text;
  signer_total integer;
  placement_total integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into request_row
  from public.signature_requests
  where id = target_request_id
  for update;

  if not found or not public.can_manage_org(request_row.organization_id) then
    raise exception 'Signature request is unavailable' using errcode = '42501';
  end if;

  if request_row.status <> 'completed'
     or request_row.completed_at is null
     or expected_source_sha256 is null
     or expected_source_sha256 !~ '^[a-f0-9]{64}$'
     or expected_source_sha256 <> request_row.document_sha256 then
    raise exception 'Only the exact completed source version can be finalized' using errcode = '23514';
  end if;

  select count(*) into signer_total
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and s.status = 'signed'
    and s.consented_at is not null
    and s.consent_version is not null
    and s.signed_at is not null
    and s.typed_signature_name is not null;

  if signer_total = 0 or signer_total <> (
    select count(*) from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
  ) then
    raise exception 'Every signer must have complete consent and signature evidence' using errcode = '23514';
  end if;

  select count(*) into placement_total
  from public.signature_placements p
  where p.signature_request_id = request_row.id
    and p.organization_id = request_row.organization_id;

  if placement_total = 0 or exists (
    select 1 from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
      and not exists (
        select 1 from public.signature_placements p
        where p.signature_request_id = s.signature_request_id
          and p.organization_id = s.organization_id
          and p.signer_id = s.id
          and p.placement_kind = 'signature'
          and p.required
      )
  ) then
    raise exception 'Every signer must have a required signature placement' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.signature_pdf_finalizations f
    where f.signature_request_id = request_row.id
      and f.organization_id = request_row.organization_id
      and f.status = 'ready'
  ) then
    raise exception 'This signature request already has a finalized PDF' using errcode = '55000';
  end if;

  select * into pending_row
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id
    and f.status = 'upload_pending'
  order by f.attempt_number desc
  limit 1
  for update;

  if found then
    return query select pending_row.id, pending_row.storage_path, pending_row.attempt_number;
    return;
  end if;

  select coalesce(max(f.attempt_number), 0) + 1 into next_attempt
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id;

  if next_attempt > 1000 then
    raise exception 'Finalization retry limit reached' using errcode = '54000';
  end if;

  new_id := gen_random_uuid();
  new_path := request_row.organization_id::text || '/' || request_row.document_id::text
    || '/' || request_row.id::text || '/' || new_id::text || '.pdf';

  insert into public.signature_pdf_finalizations(
    id, organization_id, signature_request_id, document_id, document_version_id,
    attempt_number, source_document_sha256, storage_path, created_by
  ) values (
    new_id, request_row.organization_id, request_row.id, request_row.document_id,
    request_row.document_version_id, next_attempt, request_row.document_sha256, new_path, actor_id
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_pdf.finalization_reserved',
    'signature_request', request_row.id,
    jsonb_build_object('finalization_id', new_id, 'attempt_number', next_attempt)
  );

  return query select new_id, new_path, next_attempt;
end;
$$;

create or replace function public.complete_signature_pdf_finalization(
  target_finalization_id uuid,
  target_final_pdf_sha256 text,
  target_evidence_sha256 text,
  target_byte_size bigint,
  target_page_count integer,
  target_placed_graphic_count integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
  actual_placement_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;

  if finalization_row.status = 'ready'
     and finalization_row.final_pdf_sha256 = target_final_pdf_sha256
     and finalization_row.evidence_sha256 = target_evidence_sha256 then
    return;
  end if;

  if finalization_row.status <> 'upload_pending'
     or target_final_pdf_sha256 is null or target_final_pdf_sha256 !~ '^[a-f0-9]{64}$'
     or target_evidence_sha256 is null or target_evidence_sha256 !~ '^[a-f0-9]{64}$'
     or target_byte_size not between 1 and 52428800
     or target_page_count not between 1 and 1000
     or target_placed_graphic_count not between 1 and 100 then
    raise exception 'Final PDF metadata is invalid or the attempt is not pending' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.signature_requests r
    where r.id = finalization_row.signature_request_id
      and r.organization_id = finalization_row.organization_id
      and r.status = 'completed'
      and r.document_sha256 = finalization_row.source_document_sha256
  ) then
    raise exception 'The signing request is no longer eligible for finalization' using errcode = '23514';
  end if;

  select count(*) into actual_placement_count
  from public.signature_placements p
  where p.signature_request_id = finalization_row.signature_request_id
    and p.organization_id = finalization_row.organization_id;

  if actual_placement_count <> target_placed_graphic_count then
    raise exception 'Final PDF placement count does not match the frozen placement set' using errcode = '23514';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-finalized-signatures'
      and o.name = finalization_row.storage_path
  ) then
    raise exception 'The finalized PDF object is missing from private Storage' using errcode = 'P0002';
  end if;

  update public.signature_pdf_finalizations
  set status = 'ready',
      final_pdf_sha256 = target_final_pdf_sha256,
      evidence_sha256 = target_evidence_sha256,
      byte_size = target_byte_size,
      page_count = target_page_count,
      placed_graphic_count = target_placed_graphic_count,
      ready_at = now()
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalized',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object(
      'signature_request_id', finalization_row.signature_request_id,
      'source_document_sha256', finalization_row.source_document_sha256,
      'final_pdf_sha256', target_final_pdf_sha256,
      'evidence_sha256', target_evidence_sha256,
      'byte_size', target_byte_size,
      'page_count', target_page_count,
      'placed_graphic_count', target_placed_graphic_count
    )
  );
end;
$$;

create or replace function public.fail_signature_pdf_finalization(
  target_finalization_id uuid,
  target_failure_code text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_failure_code is null or target_failure_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'A safe failure code is required' using errcode = '22023';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;
  if finalization_row.status = 'failed' then
    return;
  end if;
  if finalization_row.status <> 'upload_pending' then
    raise exception 'Only a pending finalization can be marked failed' using errcode = '55000';
  end if;

  update public.signature_pdf_finalizations
  set status = 'failed', failure_code = target_failure_code
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalization_failed',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object('signature_request_id', finalization_row.signature_request_id,
      'failure_code', target_failure_code)
  );
end;
$$;

revoke all on function public.reserve_signature_pdf_finalization(uuid, text) from public;
revoke all on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) from public;
revoke all on function public.fail_signature_pdf_finalization(uuid, text) from public;
grant execute on function public.reserve_signature_pdf_finalization(uuid, text) to authenticated;
grant execute on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) to authenticated;
grant execute on function public.fail_signature_pdf_finalization(uuid, text) to authenticated;

      and byte_size is not null and byte_size between 1 and 52428800
      and page_count is not null and page_count between 1 and 1000
      and placed_graphic_count is not null and placed_graphic_count between 1 and 100
      and ready_at is not null
      and failure_code is null)
    or
    (status = 'upload_pending'
      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code is null)
    or
    (status = 'failed'
      and final_pdf_sha256 is null
      and evidence_sha256 is null
      and byte_size is null
      and page_count is null
      and placed_graphic_count is null
      and ready_at is null
      and failure_code ~ '^[a-z0-9_]{1,64}$')
  ),
  unique (signature_request_id, organization_id, attempt_number)
);

create unique index signature_pdf_finalizations_one_ready_per_request
  on public.signature_pdf_finalizations(signature_request_id, organization_id)
  where status = 'ready';

create index signature_pdf_finalizations_org_request_idx
  on public.signature_pdf_finalizations(organization_id, signature_request_id, created_at desc);

alter table public.signature_pdf_finalizations enable row level security;
revoke all on public.signature_pdf_finalizations from anon, authenticated;
grant select on public.signature_pdf_finalizations to authenticated;

create policy signature_pdf_finalizations_select_managers
on public.signature_pdf_finalizations for select to authenticated
using (public.can_manage_org(organization_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pactora-finalized-signatures',
  'pactora-finalized-signatures',
  false,
  52428800,
  array['application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy pactora_finalized_signatures_select
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-finalized-signatures'
  and exists (
    select 1 from public.signature_pdf_finalizations f
    where f.storage_path = storage.objects.name
      and f.status = 'ready'
      and public.can_manage_org(f.organization_id)
  )
);

create or replace function public.reserve_signature_pdf_finalization(
  target_request_id uuid,
  expected_source_sha256 text
)
returns table(finalization_id uuid, storage_path text, attempt_number integer)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  pending_row public.signature_pdf_finalizations%rowtype;
  next_attempt integer;
  new_id uuid;
  new_path text;
  signer_total integer;
  placement_total integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into request_row
  from public.signature_requests
  where id = target_request_id
  for update;

  if not found or not public.can_manage_org(request_row.organization_id) then
    raise exception 'Signature request is unavailable' using errcode = '42501';
  end if;

  if request_row.status <> 'completed'
     or request_row.completed_at is null
     or expected_source_sha256 is null
     or expected_source_sha256 !~ '^[a-f0-9]{64}$'
     or expected_source_sha256 <> request_row.document_sha256 then
    raise exception 'Only the exact completed source version can be finalized' using errcode = '23514';
  end if;

  select count(*) into signer_total
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and s.status = 'signed'
    and s.consented_at is not null
    and s.consent_version is not null
    and s.signed_at is not null
    and s.typed_signature_name is not null;

  if signer_total = 0 or signer_total <> (
    select count(*) from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
  ) then
    raise exception 'Every signer must have complete consent and signature evidence' using errcode = '23514';
  end if;

  select count(*) into placement_total
  from public.signature_placements p
  where p.signature_request_id = request_row.id
    and p.organization_id = request_row.organization_id;

  if placement_total = 0 or exists (
    select 1 from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
      and not exists (
        select 1 from public.signature_placements p
        where p.signature_request_id = s.signature_request_id
          and p.organization_id = s.organization_id
          and p.signer_id = s.id
          and p.placement_kind = 'signature'
          and p.required
      )
  ) then
    raise exception 'Every signer must have a required signature placement' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.signature_pdf_finalizations f
    where f.signature_request_id = request_row.id
      and f.organization_id = request_row.organization_id
      and f.status = 'ready'
  ) then
    raise exception 'This signature request already has a finalized PDF' using errcode = '55000';
  end if;

  select * into pending_row
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id
    and f.status = 'upload_pending'
  order by f.attempt_number desc
  limit 1
  for update;

  if found then
    return query select pending_row.id, pending_row.storage_path, pending_row.attempt_number;
    return;
  end if;

  select coalesce(max(f.attempt_number), 0) + 1 into next_attempt
  from public.signature_pdf_finalizations f
  where f.signature_request_id = request_row.id
    and f.organization_id = request_row.organization_id;

  if next_attempt > 1000 then
    raise exception 'Finalization retry limit reached' using errcode = '54000';
  end if;

  new_id := gen_random_uuid();
  new_path := request_row.organization_id::text || '/' || request_row.document_id::text
    || '/' || request_row.id::text || '/' || new_id::text || '.pdf';

  insert into public.signature_pdf_finalizations(
    id, organization_id, signature_request_id, document_id, document_version_id,
    attempt_number, source_document_sha256, storage_path, created_by
  ) values (
    new_id, request_row.organization_id, request_row.id, request_row.document_id,
    request_row.document_version_id, next_attempt, request_row.document_sha256, new_path, actor_id
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_pdf.finalization_reserved',
    'signature_request', request_row.id,
    jsonb_build_object('finalization_id', new_id, 'attempt_number', next_attempt)
  );

  return query select new_id, new_path, next_attempt;
end;
$$;

create or replace function public.complete_signature_pdf_finalization(
  target_finalization_id uuid,
  target_final_pdf_sha256 text,
  target_evidence_sha256 text,
  target_byte_size bigint,
  target_page_count integer,
  target_placed_graphic_count integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
  actual_placement_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;

  if finalization_row.status = 'ready'
     and finalization_row.final_pdf_sha256 = target_final_pdf_sha256
     and finalization_row.evidence_sha256 = target_evidence_sha256 then
    return;
  end if;

  if finalization_row.status <> 'upload_pending'
     or target_final_pdf_sha256 is null or target_final_pdf_sha256 !~ '^[a-f0-9]{64}$'
     or target_evidence_sha256 is null or target_evidence_sha256 !~ '^[a-f0-9]{64}$'
     or target_byte_size not between 1 and 52428800
     or target_page_count not between 1 and 1000
     or target_placed_graphic_count not between 1 and 100 then
    raise exception 'Final PDF metadata is invalid or the attempt is not pending' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.signature_requests r
    where r.id = finalization_row.signature_request_id
      and r.organization_id = finalization_row.organization_id
      and r.status = 'completed'
      and r.document_sha256 = finalization_row.source_document_sha256
  ) then
    raise exception 'The signing request is no longer eligible for finalization' using errcode = '23514';
  end if;

  select count(*) into actual_placement_count
  from public.signature_placements p
  where p.signature_request_id = finalization_row.signature_request_id
    and p.organization_id = finalization_row.organization_id;

  if actual_placement_count <> target_placed_graphic_count then
    raise exception 'Final PDF placement count does not match the frozen placement set' using errcode = '23514';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'pactora-finalized-signatures'
      and o.name = finalization_row.storage_path
  ) then
    raise exception 'The finalized PDF object is missing from private Storage' using errcode = 'P0002';
  end if;

  update public.signature_pdf_finalizations
  set status = 'ready',
      final_pdf_sha256 = target_final_pdf_sha256,
      evidence_sha256 = target_evidence_sha256,
      byte_size = target_byte_size,
      page_count = target_page_count,
      placed_graphic_count = target_placed_graphic_count,
      ready_at = now()
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalized',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object(
      'signature_request_id', finalization_row.signature_request_id,
      'source_document_sha256', finalization_row.source_document_sha256,
      'final_pdf_sha256', target_final_pdf_sha256,
      'evidence_sha256', target_evidence_sha256,
      'byte_size', target_byte_size,
      'page_count', target_page_count,
      'placed_graphic_count', target_placed_graphic_count
    )
  );
end;
$$;

create or replace function public.fail_signature_pdf_finalization(
  target_finalization_id uuid,
  target_failure_code text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_failure_code is null or target_failure_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'A safe failure code is required' using errcode = '22023';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'PDF finalization is unavailable' using errcode = '42501';
  end if;
  if finalization_row.status = 'failed' then
    return;
  end if;
  if finalization_row.status <> 'upload_pending' then
    raise exception 'Only a pending finalization can be marked failed' using errcode = '55000';
  end if;

  update public.signature_pdf_finalizations
  set status = 'failed', failure_code = target_failure_code
  where id = finalization_row.id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_pdf.finalization_failed',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object('signature_request_id', finalization_row.signature_request_id,
      'failure_code', target_failure_code)
  );
end;
$$;

revoke all on function public.reserve_signature_pdf_finalization(uuid, text) from public;
revoke all on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) from public;
revoke all on function public.fail_signature_pdf_finalization(uuid, text) from public;
grant execute on function public.reserve_signature_pdf_finalization(uuid, text) to authenticated;
grant execute on function public.complete_signature_pdf_finalization(uuid, text, text, bigint, integer, integer) to authenticated;
grant execute on function public.fail_signature_pdf_finalization(uuid, text) to authenticated;
