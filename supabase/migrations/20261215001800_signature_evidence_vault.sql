-- Immutable, manager-only evidence snapshots for finalized Pactora Sign documents.
create table public.signature_evidence_vaults (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  signature_request_id uuid not null,
  finalization_id uuid not null references public.signature_pdf_finalizations(id) on delete restrict,
  snapshot_version integer not null default 1 check (snapshot_version = 1),
  snapshot_payload jsonb not null check (jsonb_typeof(snapshot_payload) = 'object'),
  snapshot_canonical_json text not null,
  snapshot_sha256 text not null check (snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  event_count integer not null check (event_count >= 0),
  signer_count integer not null check (signer_count between 1 and 10),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (signature_request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  unique (id, organization_id)
);
create index signature_evidence_vaults_request_idx
  on public.signature_evidence_vaults(organization_id, signature_request_id, created_at desc);
alter table public.signature_evidence_vaults enable row level security;
revoke all on public.signature_evidence_vaults from anon, authenticated;
grant select on public.signature_evidence_vaults to authenticated;
create policy signature_evidence_vaults_manager_read
on public.signature_evidence_vaults for select to authenticated
using (public.can_manage_org(organization_id));

create or replace function public.create_signature_evidence_vault(
  target_finalization_id uuid,
  target_snapshot_payload jsonb,
  target_snapshot_canonical_json text,
  target_event_count integer,
  target_signer_count integer
)
returns table(vault_id uuid, snapshot_sha256 text)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
  request_row public.signature_requests%rowtype;
  new_id uuid;
  digest_value text;
  actual_event_count integer;
  actual_signer_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_snapshot_payload is null
     or jsonb_typeof(target_snapshot_payload) <> 'object'
     or target_snapshot_canonical_json is null
     or char_length(target_snapshot_canonical_json) < 2
     or target_snapshot_canonical_json::jsonb <> target_snapshot_payload
     or target_event_count < 0
     or target_signer_count not between 1 and 10 then
    raise exception 'Evidence snapshot is invalid' using errcode = '22023';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for share;
  if not found or finalization_row.status <> 'ready'
     or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'Finalized document is unavailable' using errcode = '42501';
  end if;

  select * into request_row
  from public.signature_requests
  where id = finalization_row.signature_request_id
    and organization_id = finalization_row.organization_id
  for share;
  if not found or request_row.status <> 'completed' or request_row.completed_at is null then
    raise exception 'Completed signature request is required' using errcode = '23514';
  end if;

  if target_snapshot_payload->>'finalizationId' is distinct from finalization_row.id::text
     or target_snapshot_payload->>'finalPdfSha256' is distinct from finalization_row.final_pdf_sha256
     or target_snapshot_payload->>'sourceDocumentSha256' is distinct from finalization_row.source_document_sha256
     or target_snapshot_payload->>'evidenceSha256' is distinct from finalization_row.evidence_sha256
     or target_snapshot_payload->>'requestId' is distinct from request_row.id::text
     or target_snapshot_payload->>'organizationId' is distinct from finalization_row.organization_id::text then
    raise exception 'Snapshot does not match the immutable finalization record' using errcode = '23514';
  end if;

  if jsonb_typeof(target_snapshot_payload->'signers') is distinct from 'array'
     or jsonb_typeof(target_snapshot_payload->'timeline') is distinct from 'array' then
    raise exception 'Snapshot signer and timeline collections must be arrays' using errcode = '23514';
  end if;

  if jsonb_array_length(target_snapshot_payload->'signers') <> target_signer_count
     or jsonb_array_length(target_snapshot_payload->'timeline') <> target_event_count then
    raise exception 'Snapshot collection counts do not match the submitted evidence' using errcode = '23514';
  end if;

  select count(*) into actual_signer_count
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and s.status = 'signed'
    and s.consented_at is not null
    and s.consent_version is not null
    and s.signed_at is not null
    and s.typed_signature_name is not null;
  if actual_signer_count <> target_signer_count or actual_signer_count <> (
    select count(*) from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
  ) then
    raise exception 'Complete signer evidence is required for the vault' using errcode = '23514';
  end if;

  select
    (select count(*) from public.signature_events e
      where e.signature_request_id = request_row.id
        and e.organization_id = request_row.organization_id)
    + (select count(*) from public.audit_logs a
      where a.organization_id = request_row.organization_id
        and a.entity_id in (request_row.id, finalization_row.id))
  into actual_event_count;
  if actual_event_count <> target_event_count then
    raise exception 'Timeline event count does not match the persisted audit trail' using errcode = '23514';
  end if;

  digest_value := encode(public.digest(convert_to(target_snapshot_canonical_json, 'UTF8'), 'sha256'), 'hex');
  insert into public.signature_evidence_vaults(
    organization_id, signature_request_id, finalization_id,
    snapshot_payload, snapshot_canonical_json, snapshot_sha256,
    event_count, signer_count, created_by
  ) values (
    finalization_row.organization_id, request_row.id, finalization_row.id,
    target_snapshot_payload, target_snapshot_canonical_json, digest_value,
    target_event_count, target_signer_count, actor_id
  ) returning id into new_id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    finalization_row.organization_id, actor_id, 'signature_evidence_vault.created',
    'signature_evidence_vault', new_id,
    jsonb_build_object(
      'finalization_id', finalization_row.id,
      'snapshot_sha256', digest_value,
      'event_count', target_event_count,
      'signer_count', target_signer_count
    )
  );
  return query select new_id, digest_value;
end;
$$;

create or replace function public.prevent_signature_evidence_vault_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Evidence vault snapshots are immutable' using errcode = '55000';
end;
$$;
create trigger signature_evidence_vaults_immutable
before update or delete on public.signature_evidence_vaults
for each row execute function public.prevent_signature_evidence_vault_mutation();

revoke all on function public.create_signature_evidence_vault(uuid, jsonb, text, integer, integer) from public, anon;
grant execute on function public.create_signature_evidence_vault(uuid, jsonb, text, integer, integer) to authenticated;
