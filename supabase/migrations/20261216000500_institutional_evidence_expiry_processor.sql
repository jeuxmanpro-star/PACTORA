-- Expire accepted institutional evidence on a bounded, retry-safe daily schedule.
create or replace function public.process_institutional_evidence_expirations(
  target_today date default null,
  target_batch_size integer default 200
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  actor_role text:=coalesce(current_setting('request.jwt.claim.role',true),'');
  effective_today date:=coalesce(target_today,current_date);
  batch_size integer:=coalesce(target_batch_size,200);
  item record;
  processed integer:=0;\n  updated_id uuid;
begin
  if actor_role<>'service_role' then
    raise exception 'Trusted service role required' using errcode='42501';
  end if;
  if effective_today>current_date or batch_size<1 or batch_size>500 then
    raise exception 'Invalid expiry processing window or batch size' using errcode='22023';
  end if;

  for item in
    select d.id,d.organization_id,d.latest_version_id,d.expires_at,d.status
    from public.organization_verification_documents d
    where d.status='accepted'
      and d.expires_at is not null
      and d.expires_at<=effective_today
    order by d.expires_at asc,d.id asc
    for update skip locked
    limit batch_size
  loop
    updated_id:=null;
    update public.organization_verification_documents
      set status='expired',updated_at=now()
      where id=item.id and organization_id=item.organization_id and status='accepted'
      returning id into updated_id;

    if updated_id is not null then
      insert into public.organization_verification_document_events(
        organization_id,document_id,version_id,event_type,actor_user_id,metadata
      ) values (
        item.organization_id,updated_id,item.latest_version_id,'expired',null,
        jsonb_build_object(
          'source','scheduled_expiry_processor',
          'previous_status','accepted',
          'expires_at',item.expires_at,
          'processed_on',effective_today
        )
      );

      insert into public.audit_logs(
        organization_id,actor_user_id,action,entity_type,entity_id,metadata
      ) values (
        item.organization_id,null,'organization.verification.evidence_expired',
        'organization_verification_document',updated_id,
        jsonb_build_object(
          'expires_at',item.expires_at,
          'version_id',item.latest_version_id,
          'source','scheduled_expiry_processor'
        )
      );
      processed:=processed+1;
    end if;
  end loop;

  return jsonb_build_object(
    'processed',processed,
    'batch_size',batch_size,
    'processed_on',effective_today,
    'has_more',processed=batch_size
  );
end;
$$;

revoke all on function public.process_institutional_evidence_expirations(date,integer) from public,anon,authenticated;
grant execute on function public.process_institutional_evidence_expirations(date,integer) to service_role;

comment on function public.process_institutional_evidence_expirations(date,integer) is
  'Idempotently marks accepted institutional evidence expired after its declared expiry date. Service-role only; bounded batches; document update triggers create a new immutable Trust Engine assessment.';
