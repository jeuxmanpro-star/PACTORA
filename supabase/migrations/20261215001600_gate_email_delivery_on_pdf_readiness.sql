-- Invitation emails are staged securely but cannot be sent until PDF placements are ready.
alter table public.signature_email_deliveries
  drop constraint signature_email_deliveries_status_check;
alter table public.signature_email_deliveries
  add constraint signature_email_deliveries_status_check
  check (status in ('awaiting_configuration','queued','sending','retry_wait','sent','delivered','delivery_delayed','bounced','complained','failed','cancelled'));

drop index if exists public.signature_email_delivery_one_active_idx;
create unique index signature_email_delivery_one_active_idx
  on public.signature_email_deliveries(signer_id)
  where status in ('awaiting_configuration','queued','sending','retry_wait');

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
  'signature_invitation.email_resent','signature_invitation.email_activated',
  'signature_signer.expired','signature_request.expired'
));

create or replace function public.activate_signature_email_deliveries(target_request_id uuid)
returns integer
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  request_row public.signature_requests%rowtype;
  affected integer := 0;
  delivery_row record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  select * into request_row from public.signature_requests
  where id = target_request_id for update;
  if not found or not public.can_manage_org(request_row.organization_id) then
    raise exception 'Signature request not found or manager access required' using errcode = '42501';
  end if;
  if request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now() then
    raise exception 'Signature request is no longer actionable' using errcode = '55000';
  end if;
  if not public.signature_request_has_required_placements(
    request_row.id,request_row.organization_id
  ) then
    raise exception 'Required PDF signature placements are not configured' using errcode = '55000';
  end if;

  for delivery_row in
    with activated as (
      update public.signature_email_deliveries
      set status = 'queued',next_attempt_at = now(),updated_at = now()
      where signature_request_id = request_row.id
        and organization_id = request_row.organization_id
        and status = 'awaiting_configuration'
      returning id,signer_id
    )
    select id,signer_id from activated
  loop
    affected := affected + 1;
    insert into public.signature_events(
      organization_id,signature_request_id,signer_id,event_type,metadata
    ) values (
      request_row.organization_id,request_row.id,delivery_row.signer_id,
      'signature_invitation.email_activated',
      jsonb_build_object('delivery_id',delivery_row.id,'reason','pdf_placements_ready')
    );
  end loop;
  return affected;
end;
$$;
revoke all on function public.activate_signature_email_deliveries(uuid) from public, anon;
grant execute on function public.activate_signature_email_deliveries(uuid) to authenticated;
