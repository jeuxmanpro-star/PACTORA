-- Pactora Sign request cancellation and safe invitation renewal.
-- Raw bearer tokens remain outside PostgreSQL; renewal replaces the digest atomically.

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
    'signature_invitation.email_sent',
    'signature_invitation.email_failed',
    'signature_request.cancelled',
    'signature_signer.revoked',
    'signature_invitation.renewed'
  ));

create or replace function public.cancel_signature_request(
  target_request_id uuid,
  cancellation_reason text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  signer_row public.signature_signers%rowtype;
  normalized_reason text := nullif(btrim(cancellation_reason), '');
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = target_request_id
  for update;

  if not found then
    raise exception 'Signature request not found' using errcode = 'P0002';
  end if;
  if not public.can_manage_org(request_row.organization_id) then
    raise exception 'A manager role is required to cancel signature requests' using errcode = '42501';
  end if;
  if request_row.status not in ('pending','partially_signed') then
    raise exception 'Only active signature requests can be cancelled' using errcode = '55000';
  end if;
  if normalized_reason is not null and char_length(normalized_reason) > 500 then
    raise exception 'Cancellation reason is too long' using errcode = '22023';
  end if;

  update public.signature_requests
  set status = 'cancelled', completed_at = null
  where id = target_request_id;

  for signer_row in
    select s.* from public.signature_signers s
    where s.signature_request_id = target_request_id
      and s.status in ('pending','viewed')
    for update
  loop
    update public.signature_signers
    set status = 'revoked',
        invitation_token_hash = case
          when signer_type = 'external'
            then encode(public.digest(gen_random_uuid()::text, 'sha256'), 'hex')
          else invitation_token_hash
        end,
        invitation_expires_at = case
          when signer_type = 'external' then now()
          else invitation_expires_at
        end
    where id = signer_row.id;

    insert into public.signature_events(
      organization_id, signature_request_id, signer_id, event_type, actor_user_id, metadata
    ) values (
      request_row.organization_id, target_request_id, signer_row.id,
      'signature_signer.revoked', actor_id,
      jsonb_build_object('reason','request_cancelled')
    );
  end loop;

  insert into public.signature_events(
    organization_id, signature_request_id, event_type, actor_user_id, metadata
  ) values (
    request_row.organization_id, target_request_id, 'signature_request.cancelled', actor_id,
    jsonb_build_object('reason', normalized_reason)
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_request.cancelled',
    'signature_request', target_request_id,
    jsonb_build_object('reason', normalized_reason)
  );
end;
$$;

revoke all on function public.cancel_signature_request(uuid,text) from public, anon;
grant execute on function public.cancel_signature_request(uuid,text) to authenticated;

create or replace function public.renew_signature_invitation(
  target_request_id uuid,
  target_signer_id uuid,
  replacement_token_hash text,
  requested_expires_at timestamptz
)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  signer_row public.signature_signers%rowtype;
  effective_expiry timestamptz;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if replacement_token_hash is null
     or replacement_token_hash !~ '^[a-f0-9]{64}$'
     or requested_expires_at is null
     or requested_expires_at <= now() + interval '1 hour'
     or requested_expires_at > now() + interval '7 days' then
    raise exception 'Invalid replacement invitation details' using errcode = '22023';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = target_request_id
  for update;
  if not found then
    raise exception 'Signature request not found' using errcode = 'P0002';
  end if;
  if not public.can_manage_org(request_row.organization_id) then
    raise exception 'A manager role is required to renew invitations' using errcode = '42501';
  end if;
  if request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now() then
    raise exception 'The signature request is no longer active' using errcode = '55000';
  end if;

  select s.* into signer_row
  from public.signature_signers s
  where s.id = target_signer_id
    and s.signature_request_id = target_request_id
    and s.organization_id = request_row.organization_id
  for update;
  if not found then
    raise exception 'Signature signer not found' using errcode = 'P0002';
  end if;
  if signer_row.signer_type <> 'external'
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Only unsigned external invitations can be renewed' using errcode = '55000';
  end if;

  effective_expiry := least(requested_expires_at, request_row.expires_at);
  if effective_expiry <= now() + interval '1 hour' then
    raise exception 'The request expires too soon for a renewed invitation' using errcode = '22023';
  end if;

  update public.signature_signers
  set invitation_token_hash = replacement_token_hash,
      invitation_expires_at = effective_expiry,
      status = 'pending',
      invitation_email_status = 'not_configured',
      invitation_email_sent_at = null,
      invitation_email_provider_id = null,
      invitation_email_error_code = null
  where id = target_signer_id;

  insert into public.signature_events(
    organization_id, signature_request_id, signer_id, event_type, actor_user_id, metadata
  ) values (
    request_row.organization_id, target_request_id, target_signer_id,
    'signature_invitation.renewed', actor_id,
    jsonb_build_object('expires_at', effective_expiry, 'previous_status', signer_row.status)
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_invitation.renewed',
    'signature_signer', target_signer_id,
    jsonb_build_object('signature_request_id', target_request_id, 'expires_at', effective_expiry)
  );

  return effective_expiry;
end;
$$;

revoke all on function public.renew_signature_invitation(uuid,uuid,text,timestamptz) from public, anon;
grant execute on function public.renew_signature_invitation(uuid,uuid,text,timestamptz) to authenticated;
