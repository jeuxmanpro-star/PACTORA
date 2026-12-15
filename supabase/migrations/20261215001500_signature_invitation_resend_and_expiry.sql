-- Explicit resend of a valid invitation and deterministic request expiry.
alter table public.signature_signers
  drop constraint signature_signers_status_check;
alter table public.signature_signers
  add constraint signature_signers_status_check
  check (status in ('pending','viewed','signed','declined','revoked','expired'));

alter table public.signature_events drop constraint signature_events_event_type_check;
alter table public.signature_events add constraint signature_events_event_type_check
check (event_type in (
  'signature_request.created','signature_signer.added','signature_invitation.viewed',
  'signature_consent.accepted','signature_signer.signed','signature_signer.declined',
  'signature_request.completed','signature_request.declined',
  'signature_invitation.email_queued','signature_invitation.email_sent',
  'signature_invitation.email_failed','signature_invitation.email_retried',
  'signature_invitation.email_delivered','signature_invitation.email_delayed',
  'signature_invitation.email_bounced','signature_invitation.email_complained',
  'signature_invitation.email_resent','signature_signer.expired','signature_request.expired'
));

create or replace function public.expire_signature_requests()
returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  request_candidate record;
  request_row record;
  signer_row record;
  expired_requests integer := 0;
  expired_signers integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;

  -- Match respond_to_signature_invitation lock order: signer rows first, request second.
  for request_candidate in
    select id,organization_id from public.signature_requests
    where status in ('pending','partially_signed') and expires_at <= now()
    order by id
  loop
    perform 1 from public.signature_signers
    where signature_request_id = request_candidate.id
      and organization_id = request_candidate.organization_id
      and status in ('pending','viewed')
    order by id for update;

    select id,organization_id into request_row
    from public.signature_requests
    where id = request_candidate.id
      and organization_id = request_candidate.organization_id
      and status in ('pending','partially_signed')
      and expires_at <= now()
    for update;
    if not found then continue; end if;

    update public.signature_requests set status = 'expired'
    where id = request_row.id and organization_id = request_row.organization_id;
    insert into public.signature_events(
      organization_id,signature_request_id,event_type,metadata
    ) values (
      request_row.organization_id,request_row.id,'signature_request.expired',
      jsonb_build_object('expired_at',now())
    );
    for signer_row in
      select id from public.signature_signers
      where signature_request_id = request_row.id
        and organization_id = request_row.organization_id
        and status in ('pending','viewed')
      for update
    loop
      update public.signature_signers set status = 'expired' where id = signer_row.id;
      expired_signers := expired_signers + 1;
      insert into public.signature_events(
        organization_id,signature_request_id,signer_id,event_type,metadata
      ) values (
        request_row.organization_id,request_row.id,signer_row.id,
        'signature_signer.expired',jsonb_build_object('expired_at',now())
      );
    end loop;
    expired_requests := expired_requests + 1;
  end loop;
  return jsonb_build_object('requests_expired',expired_requests,'signers_expired',expired_signers);
end;
$$;
revoke all on function public.expire_signature_requests() from public, anon, authenticated;
grant execute on function public.expire_signature_requests() to service_role;

create or replace function public.resend_signature_email_delivery(target_delivery_id uuid)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  previous public.signature_email_deliveries%rowtype;
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  next_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select * into previous from public.signature_email_deliveries
  where id = target_delivery_id for update;
  if not found or not public.can_manage_org(previous.organization_id) then
    raise exception 'Delivery not found or manager access required' using errcode = '42501';
  end if;
  if previous.status not in ('sent','delivered','delivery_delayed') then
    raise exception 'Only a previously accepted invitation can be resent' using errcode = '55000';
  end if;
  if (select count(*) from public.signature_email_deliveries where signer_id = previous.signer_id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Invitation email resend limit reached' using errcode = '55000';
  end if;
  select * into signer_row from public.signature_signers where id = previous.signer_id;
  select * into request_row from public.signature_requests where id = previous.signature_request_id;
  if request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now()
     or signer_row.invitation_expires_at <= now()
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Invitation has expired or is no longer actionable' using errcode = '55000';
  end if;
  if exists (
    select 1 from public.signature_email_deliveries
    where signer_id = previous.signer_id and status in ('queued','sending','retry_wait')
  ) then
    raise exception 'An active delivery already exists' using errcode = '23505';
  end if;
  insert into public.signature_email_deliveries(
    organization_id,signature_request_id,signer_id,recipient_email,
    encrypted_payload,email_kind,reminder_sequence
  ) values (
    previous.organization_id,previous.signature_request_id,previous.signer_id,
    previous.recipient_email,previous.encrypted_payload,
    'invitation',0
  ) returning id into next_id;
  insert into public.signature_events(
    organization_id,signature_request_id,signer_id,event_type,metadata
  ) values (
    previous.organization_id,previous.signature_request_id,previous.signer_id,
    'signature_invitation.email_resent',
    jsonb_build_object('previous_delivery_id',previous.id,'delivery_id',next_id)
  );
  return next_id;
end;
$$;
revoke all on function public.resend_signature_email_delivery(uuid) from public, anon;
grant execute on function public.resend_signature_email_delivery(uuid) to authenticated;
