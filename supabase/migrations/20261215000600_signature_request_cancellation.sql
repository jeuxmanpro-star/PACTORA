-- Manager-controlled cancellation for an outstanding signature request.
-- Pending invitation tokens remain hashed, but revoked signer states make them unusable.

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
    'signature_request.cancelled'
  ));

create or replace function public.cancel_signature_request(target_signature_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  revoked_count integer := 0;
  now_at timestamptz := now();
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = target_signature_request_id
  for update;

  if not found then
    raise exception 'Signature request not found' using errcode = 'P0002';
  end if;

  if not public.can_manage_org(request_row.organization_id) then
    raise exception 'A manager role is required to cancel this request' using errcode = '42501';
  end if;

  if request_row.status not in ('pending', 'partially_signed') then
    raise exception 'Only outstanding signature requests can be cancelled' using errcode = '55000';
  end if;

  update public.signature_signers
  set status = 'revoked'
  where signature_request_id = request_row.id
    and organization_id = request_row.organization_id
    and status in ('pending', 'viewed');
  get diagnostics revoked_count = row_count;

  update public.signature_requests
  set status = 'cancelled',
      completed_at = null
  where id = request_row.id;

  insert into public.signature_events(
    organization_id, signature_request_id, event_type, actor_user_id, metadata
  ) values (
    request_row.organization_id, request_row.id, 'signature_request.cancelled',
    actor_id,
    jsonb_build_object('revoked_signer_count', revoked_count, 'cancelled_at', now_at)
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_request.cancelled',
    'signature_request', request_row.id,
    jsonb_build_object('revoked_signer_count', revoked_count)
  );

  return jsonb_build_object(
    'result', 'cancelled',
    'request_id', request_row.id,
    'revoked_signer_count', revoked_count,
    'cancelled_at', now_at
  );
end;
$$;

revoke all on function public.cancel_signature_request(uuid) from public, anon;
grant execute on function public.cancel_signature_request(uuid) to authenticated;
