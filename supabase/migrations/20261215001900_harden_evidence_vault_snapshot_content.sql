-- Enforce that a manager cannot seal a fabricated timeline, signer list or placement set.
create or replace function public.validate_signature_evidence_vault_snapshot()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  finalization_row public.signature_pdf_finalizations%rowtype;
  request_row public.signature_requests%rowtype;
  expected_signers jsonb;
  expected_timeline jsonb;
  expected_placements jsonb;
  actual_signer_count integer;
  actual_event_count integer;
begin
  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = new.finalization_id
    and organization_id = new.organization_id
    and signature_request_id = new.signature_request_id
  for share;
  if not found or finalization_row.status <> 'ready' then
    raise exception 'Evidence vault finalization is unavailable' using errcode = '23514';
  end if;

  select * into request_row
  from public.signature_requests
  where id = new.signature_request_id and organization_id = new.organization_id
  for share;
  if not found or request_row.status <> 'completed' or request_row.completed_at is null then
    raise exception 'Evidence vault request is not completed' using errcode = '23514';
  end if;

  if new.snapshot_payload->>'organizationId' <> new.organization_id::text
     or new.snapshot_payload->>'requestId' <> request_row.id::text
     or new.snapshot_payload->>'finalizationId' <> finalization_row.id::text
     or new.snapshot_payload->>'sourceDocumentSha256' <> finalization_row.source_document_sha256
     or new.snapshot_payload->>'finalPdfSha256' <> finalization_row.final_pdf_sha256
     or new.snapshot_payload->>'evidenceSha256' <> finalization_row.evidence_sha256
     or new.snapshot_payload->'request'->>'id' <> request_row.id::text
     or new.snapshot_payload->'request'->>'sourceDocumentSha256' <> request_row.document_sha256
     or new.snapshot_payload->'finalization'->>'id' <> finalization_row.id::text
     or new.snapshot_payload->'finalization'->>'status' <> finalization_row.status
     or new.snapshot_payload->'finalization'->>'sourceDocumentSha256' <> finalization_row.source_document_sha256
     or new.snapshot_payload->'finalization'->>'finalPdfSha256' <> finalization_row.final_pdf_sha256
     or new.snapshot_payload->'finalization'->>'evidenceSha256' <> finalization_row.evidence_sha256
     or new.snapshot_payload->'finalization'->>'byteSize' <> finalization_row.byte_size::text
     or new.snapshot_payload->'finalization'->>'pageCount' <> finalization_row.page_count::text
     or new.snapshot_payload->'finalization'->>'placedGraphicCount' <> finalization_row.placed_graphic_count::text then
    raise exception 'Evidence snapshot metadata differs from persisted source records' using errcode = '23514';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'signerId', s.id, 'displayName', s.display_name, 'signingOrder', s.signing_order,
    'status', s.status, 'consentedAt', s.consented_at, 'consentVersion', s.consent_version,
    'signedAt', s.signed_at, 'typedSignatureName', s.typed_signature_name,
    'invitationExpiresAt', s.invitation_expires_at
  ) order by s.signing_order), '[]'::jsonb)
  into expected_signers
  from public.signature_signers s
  where s.signature_request_id = request_row.id and s.organization_id = request_row.organization_id;

  select count(*) into actual_signer_count
  from public.signature_signers s
  where s.signature_request_id = request_row.id and s.organization_id = request_row.organization_id
    and s.status = 'signed' and s.consented_at is not null and s.consent_version is not null
    and s.signed_at is not null and s.typed_signature_name is not null;

  if actual_signer_count <> new.signer_count
     or jsonb_typeof(new.snapshot_payload->'signers') is distinct from 'array'
     or jsonb_array_length(new.snapshot_payload->'signers') <> new.signer_count
     or not (new.snapshot_payload->'signers' @> expected_signers)
     or not (expected_signers @> new.snapshot_payload->'signers') then
    raise exception 'Evidence snapshot signer records do not match persisted signers' using errcode = '23514';
  end if;

  select coalesce(jsonb_agg(item order by occurred_at, event_id), '[]'::jsonb)
  into expected_timeline
  from (
    select jsonb_build_object(
      'eventId', e.id, 'source', 'signature_event', 'type', e.event_type,
      'occurredAt', e.created_at, 'signerId', e.signer_id,
      'actorUserId', e.actor_user_id, 'metadata', e.metadata
    ) as item, e.created_at as occurred_at, e.id as event_id
    from public.signature_events e
    where e.signature_request_id = request_row.id and e.organization_id = request_row.organization_id
    union all
    select jsonb_build_object(
      'eventId', a.id, 'source', 'audit_log', 'type', a.action,
      'occurredAt', a.created_at, 'entityType', a.entity_type,
      'entityId', a.entity_id, 'actorUserId', a.actor_user_id, 'metadata', a.metadata
    ) as item, a.created_at as occurred_at, a.id as event_id
    from public.audit_logs a
    where a.organization_id = request_row.organization_id
      and a.entity_id in (request_row.id, finalization_row.id)
  ) timeline_rows;

  select count(*) into actual_event_count
  from public.signature_events e
  where e.signature_request_id = request_row.id and e.organization_id = request_row.organization_id;
  actual_event_count := actual_event_count + (
    select count(*) from public.audit_logs a
    where a.organization_id = request_row.organization_id
      and a.entity_id in (request_row.id, finalization_row.id)
  );

  if actual_event_count <> new.event_count
     or jsonb_typeof(new.snapshot_payload->'timeline') is distinct from 'array'
     or jsonb_array_length(new.snapshot_payload->'timeline') <> new.event_count
     or not (new.snapshot_payload->'timeline' @> expected_timeline)
     or not (expected_timeline @> new.snapshot_payload->'timeline') then
    raise exception 'Evidence snapshot timeline differs from the persisted audit trail' using errcode = '23514';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'signerId', p.signer_id, 'kind', p.placement_kind,
    'page', p.page_number, 'x', p.x, 'y', p.y, 'width', p.width,
    'height', p.height, 'rotationDegrees', p.rotation_degrees, 'required', p.required
  ) order by p.page_number, p.id), '[]'::jsonb)
  into expected_placements
  from public.signature_placements p
  where p.signature_request_id = request_row.id and p.organization_id = request_row.organization_id;

  if jsonb_typeof(new.snapshot_payload->'placements') is distinct from 'array'
     or jsonb_array_length(new.snapshot_payload->'placements') <> jsonb_array_length(expected_placements)
     or not (new.snapshot_payload->'placements' @> expected_placements)
     or not (expected_placements @> new.snapshot_payload->'placements') then
    raise exception 'Evidence snapshot placements differ from persisted placements' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_signature_evidence_vault_snapshot() from public, anon, authenticated;
create trigger signature_evidence_vaults_validate_insert
before insert on public.signature_evidence_vaults
for each row execute function public.validate_signature_evidence_vault_snapshot();
