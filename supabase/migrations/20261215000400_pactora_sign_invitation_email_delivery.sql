-- Transactional email delivery state for external signature invitations.
alter table public.signature_signers
  add column invitation_email_status text not null default 'not_configured',
  add column invitation_email_sent_at timestamptz,
  add column invitation_email_provider_id text,
  add column invitation_email_error_code text,
  add constraint signature_signers_email_delivery_status_check
    check (invitation_email_status in ('not_configured','sent','failed')),
  add constraint signature_signers_email_delivery_shape_check
    check (
      (invitation_email_status = 'not_configured'
        and invitation_email_sent_at is null
        and invitation_email_provider_id is null
        and invitation_email_error_code is null)
      or
      (invitation_email_status = 'sent'
        and invitation_email_sent_at is not null
        and invitation_email_provider_id is not null
        and invitation_email_error_code is null)
      or
      (invitation_email_status = 'failed'
        and invitation_email_sent_at is null
        and invitation_email_provider_id is null
        and invitation_email_error_code is not null)
    );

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
    'signature_invitation.email_failed'
  ));

create or replace function public.record_signature_invitation_delivery(
  target_request_id uuid,
  target_signer_id uuid,
  target_delivery_status text,
  target_provider_message_id text default null,
  target_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  next_event text;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_delivery_status is null or target_delivery_status not in ('sent','failed') then
    raise exception 'Invalid invitation delivery status' using errcode = '22023';
  end if;
  if (target_delivery_status = 'sent'
      and (target_provider_message_id is null or char_length(target_provider_message_id) not between 1 and 200))
     or (target_delivery_status = 'failed'
      and (target_error_code is null or target_error_code !~ '^[a-z0-9_]{1,80}$')) then
    raise exception 'Invalid invitation delivery evidence' using errcode = '22023';
  end if;

  select s.* into signer_row
  from public.signature_signers s
  where s.id = target_signer_id
    and s.signature_request_id = target_request_id
  for update;
  if not found then
    raise exception 'Signature signer not found' using errcode = 'P0002';
  end if;
  if not public.can_manage_org(signer_row.organization_id) then
    raise exception 'A manager role is required to record invitation delivery' using errcode = '42501';
  end if;
  if signer_row.signer_type <> 'external' then
    raise exception 'Only external invitations use email delivery' using errcode = '22023';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = target_request_id
    and r.organization_id = signer_row.organization_id
  for update;
  if not found then
    raise exception 'Signature request not found' using errcode = 'P0002';
  end if;

  -- Delivery recording is idempotent and a provider acceptance cannot be downgraded.
  if signer_row.invitation_email_status = 'sent'
     or (signer_row.invitation_email_status = 'failed'
       and target_delivery_status = 'failed'
       and signer_row.invitation_email_error_code = target_error_code) then
    return;
  end if;

  if target_delivery_status = 'sent' then
    update public.signature_signers
    set invitation_email_status = 'sent',
        invitation_email_sent_at = now(),
        invitation_email_provider_id = target_provider_message_id,
        invitation_email_error_code = null
    where id = signer_row.id;
    next_event := 'signature_invitation.email_sent';
  else
    update public.signature_signers
    set invitation_email_status = 'failed',
        invitation_email_sent_at = null,
        invitation_email_provider_id = null,
        invitation_email_error_code = target_error_code
    where id = signer_row.id;
    next_event := 'signature_invitation.email_failed';
  end if;

  insert into public.signature_events(
    organization_id, signature_request_id, signer_id, event_type, actor_user_id, metadata
  ) values (
    signer_row.organization_id, target_request_id, signer_row.id, next_event, actor_id,
    jsonb_build_object(
      'provider','resend',
      'provider_message_id',case when target_delivery_status = 'sent' then target_provider_message_id else null end,
      'error_code',case when target_delivery_status = 'failed' then target_error_code else null end
    )
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    signer_row.organization_id, actor_id, next_event, 'signature_signer', signer_row.id,
    jsonb_build_object('signature_request_id',target_request_id,'provider','resend')
  );
end;
$$;

revoke all on function public.record_signature_invitation_delivery(uuid,uuid,text,text,text) from public;
grant execute on function public.record_signature_invitation_delivery(uuid,uuid,text,text,text) to authenticated;
