-- Unified, tenant-scoped document evidence timeline.
-- The registry projects existing immutable records; it does not duplicate or mutate them.

create or replace function public.get_document_evidence_timeline(
  target_organization_id uuid,
  target_document_id uuid,
  target_limit integer default 100
)
returns table (
  event_id text,
  event_type text,
  occurred_at timestamptz,
  actor_user_id uuid,
  title text,
  description text,
  metadata jsonb
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to read the document evidence timeline' using errcode = '42501';
  end if;
  if target_limit is null or target_limit < 1 or target_limit > 200 then
    raise exception 'Timeline limit must be between 1 and 200' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.documents d
    where d.id = target_document_id
      and d.organization_id = target_organization_id
  ) then
    raise exception 'Document not found in this organization' using errcode = 'P0002';
  end if;

  return query
  with events as (
    select
      'version:' || v.id::text as event_id,
      'document.version_uploaded'::text as event_type,
      v.created_at as occurred_at,
      v.created_by as actor_user_id,
      ('Version ' || v.version_number || ' ajoutée')::text as title,
      v.original_filename::text as description,
      jsonb_build_object(
        'version_id', v.id,
        'version_number', v.version_number,
        'mime_type', v.mime_type,
        'byte_size', v.byte_size,
        'checksum_sha256', v.checksum_sha256
      ) as metadata
    from public.document_versions v
    where v.organization_id = target_organization_id
      and v.document_id = target_document_id

    union all

    select
      'stamp:' || a.id::text,
      'stamp.applied_to_document',
      a.created_at,
      a.created_by,
      'Cachet(s) apposé(s)',
      (a.placement_count::text || ' placement(s) · version produite ' || output.version_number::text),
      jsonb_build_object(
        'application_id', a.id,
        'source_version_id', a.source_version_id,
        'output_version_id', a.output_version_id,
        'source_checksum_sha256', a.source_checksum_sha256,
        'output_checksum_sha256', a.output_checksum_sha256,
        'placement_count', a.placement_count,
        'placements', a.placements
      )
    from public.document_stamp_applications a
    join public.document_versions output
      on output.id = a.output_version_id
     and output.organization_id = a.organization_id
     and output.document_id = a.document_id
    where a.organization_id = target_organization_id
      and a.document_id = target_document_id

    union all

    select
      'audit:' || l.id::text,
      l.action,
      l.created_at,
      l.actor_user_id,
      case l.action
        when 'document.archived' then 'Document archivé'
        when 'document.updated' then 'Document modifié'
        when 'document.version_uploaded' then 'Version enregistrée'
        when 'sales_document.file_linked' then 'Pièce liée à un document commercial'
        else 'Événement documentaire'
      end,
      coalesce(l.metadata ->> 'label', l.metadata ->> 'relation_type', l.entity_type),
      jsonb_build_object('audit_id', l.id, 'entity_type', l.entity_type, 'entity_id', l.entity_id, 'details', l.metadata)
    from public.audit_logs l
    where l.organization_id = target_organization_id
      and l.action not in ('document.version_uploaded', 'stamp.applied_to_document', 'sales_document.file_linked')
      and (
        (l.entity_type = 'document' and l.entity_id = target_document_id)
        or (l.entity_type = 'document_stamp_application' and l.metadata ->> 'document_id' = target_document_id::text)
        or (l.entity_type = 'sales_document_file' and l.metadata ->> 'document_id' = target_document_id::text)
      )

    union all

    select
      'contract-evidence:' || e.id::text,
      'contract.evidence_added',
      e.created_at,
      e.added_by,
      'Preuve liée à un contrat',
      e.label,
      jsonb_build_object(
        'evidence_id', e.id,
        'contract_id', e.contract_id,
        'obligation_id', e.obligation_id,
        'evidence_type', e.evidence_type,
        'reference', e.reference
      )
    from public.contract_evidence e
    where e.organization_id = target_organization_id
      and e.document_id = target_document_id

    union all

    select
      'sales-link:' || f.id::text,
      'sales_document.file_linked',
      f.created_at,
      f.created_by,
      'Pièce jointe à un document commercial',
      f.label,
      jsonb_build_object(
        'sales_document_file_id', f.id,
        'sales_document_id', f.sales_document_id,
        'relation_type', f.relation_type
      )
    from public.sales_document_files f
    where f.organization_id = target_organization_id
      and f.document_id = target_document_id

    union all

    select
      'signature:' || se.id::text,
      'signature.' || se.event_type,
      se.occurred_at,
      se.actor_user_id,
      case se.event_type
        when 'created' then 'Circuit de signature créé'
        when 'sent' then 'Circuit de signature envoyé'
        when 'viewed' then 'Document consulté par un signataire'
        when 'signed' then 'Signature enregistrée'
        when 'declined' then 'Signature refusée'
        when 'revoked' then 'Circuit de signature révoqué'
        when 'expired' then 'Circuit de signature expiré'
        when 'certificate_generated' then 'Certificat de preuve généré'
        else 'Événement de signature'
      end,
      coalesce(p.display_name, e.title),
      jsonb_build_object(
        'envelope_id', e.id,
        'participant_id', se.participant_id,
        'signing_order', e.signing_order,
        'event_metadata', se.metadata,
        'document_version_id', e.document_version_id
      )
    from public.signature_events se
    join public.signature_envelopes e on e.id = se.envelope_id
    left join public.signature_participants p on p.id = se.participant_id
    where e.organization_id = target_organization_id
      and e.document_id = target_document_id

  )
  select e.event_id, e.event_type, e.occurred_at, e.actor_user_id,
         e.title, e.description, e.metadata
  from events e
  order by e.occurred_at desc, e.event_id desc
  limit target_limit;
end;
$$;

revoke all on function public.get_document_evidence_timeline(uuid, uuid, integer) from public, anon;
grant execute on function public.get_document_evidence_timeline(uuid, uuid, integer) to authenticated;
