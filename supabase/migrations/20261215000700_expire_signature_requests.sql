-- Scheduled expiry of outstanding signature requests.

alter table public.signature_events
  drop constraint signature_events_event_type_check;

alter table public.signature_events
  add constraint signature_events_event_type_check
  check (event_type in (
    'signature_request.created',
    'signature_signer.added',
    'signature_invitation.viewed',
    'signature_consent.accepted',
    'signature_signer.signed',
    'signature_signer.declined',
    'signature_request.completed',
    'signature_request.declined',
    'signature_request.cancelled',
    'signature_request.expired'
  ));

-- Only the Supabase service role may run this bounded, lock-safe processor.

create or replace function public.expire_signature_requests(
  target_now timestamptz default now(),
  target_batch_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  request_row public.signature_requests%rowtype;
  expired_requests integer := 0;
  revoked_signers integer := 0;
  changed_signers integer;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role is required' using errcode = '42501';
  end if;
  if target_now is null or target_batch_limit is null
     or target_batch_limit < 1 or target_batch_limit > 500 then
    raise exception 'Invalid expiry processing bounds' using errcode = '22023';
  end if;

  for request_row in
    select r.*
    from public.signature_requests r
    where r.status in ('pending', 'partially_signed')
      and r.expires_at <= target_now
    order by r.expires_at, r.id
    limit target_batch_limit
    for update skip locked
  loop
    update public.signature_signers
    set status = 'revoked'
    where signature_request_id = request_row.id
      and organization_id = request_row.organization_id
      and status in ('pending', 'viewed');
    get diagnostics changed_signers = row_count;
    revoked_signers := revoked_signers + changed_signers;

    update public.signature_requests
    set status = 'expired',
        completed_at = null
    where id = request_row.id;

    insert into public.signature_events(
      organization_id, signature_request_id, event_type, metadata
    ) values (
      request_row.organization_id, request_row.id, 'signature_request.expired',
      jsonb_build_object(
        'expired_at', target_now,
        'revoked_signer_count', changed_signers
      )
    );

    insert into public.audit_logs(
      organization_id, actor_user_id, action, entity_type, entity_id, metadata
    ) values (
      request_row.organization_id, null, 'signature_request.expired',
      'signature_request', request_row.id,
      jsonb_build_object('revoked_signer_count', changed_signers)
    );

    expired_requests := expired_requests + 1;
  end loop;

  return jsonb_build_object(
    'expired_request_count', expired_requests,
    'revoked_signer_count', revoked_signers,
    'processed_at', target_now
  );
end;
$$;

revoke all on function public.expire_signature_requests(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.expire_signature_requests(timestamptz, integer) to service_role;
