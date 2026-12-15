-- Resend delivery lifecycle webhooks. Provider event IDs are idempotent.
alter table public.signature_email_deliveries
  drop constraint signature_email_deliveries_status_check;
alter table public.signature_email_deliveries
  add constraint signature_email_deliveries_status_check
  check (status in ('queued','sending','retry_wait','sent','delivered','delivery_delayed','bounced','complained','failed','cancelled'));
alter table public.signature_email_deliveries
  drop constraint signature_email_deliveries_check;
alter table public.signature_email_deliveries
  add constraint signature_email_deliveries_sent_at_check
  check (
    (status in ('sent','delivered','delivery_delayed','bounced','complained') and sent_at is not null and provider_message_id is not null)
    or (status not in ('sent','delivered','delivery_delayed','bounced','complained') and sent_at is null)
  );

alter table public.signature_events drop constraint signature_events_event_type_check;
alter table public.signature_events add constraint signature_events_event_type_check
check (event_type in (
  'signature_request.created','signature_signer.added','signature_invitation.viewed',
  'signature_consent.accepted','signature_signer.signed','signature_signer.declined',
  'signature_request.completed','signature_request.declined',
  'signature_invitation.email_queued','signature_invitation.email_sent',
  'signature_invitation.email_failed','signature_invitation.email_retried',
  'signature_invitation.email_delivered','signature_invitation.email_delayed',
  'signature_invitation.email_bounced','signature_invitation.email_complained'
));

create index signature_email_delivery_provider_message_idx
  on public.signature_email_deliveries(provider_message_id) where provider_message_id is not null;

create table public.signature_email_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider_event_id text not null unique check (char_length(provider_event_id) between 1 and 200),
  delivery_id uuid not null references public.signature_email_deliveries(id) on delete restrict,
  event_type text not null check (event_type in (
    'email.delivered','email.delivery_delayed','email.bounced','email.complained'
  )),
  received_at timestamptz not null default now()
);
alter table public.signature_email_provider_events enable row level security;
revoke all on public.signature_email_provider_events from public, anon, authenticated;

create or replace function public.record_signature_email_provider_event(
  target_provider_message_id text,
  target_provider_event_id text,
  target_event_type text
)
returns text
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  delivery public.signature_email_deliveries%rowtype;
  next_status text;
  audit_event text;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if target_provider_message_id is null or char_length(target_provider_message_id) not between 1 and 200
     or target_provider_event_id is null or char_length(target_provider_event_id) not between 1 and 200
     or target_event_type not in ('email.delivered','email.delivery_delayed','email.bounced','email.complained') then
    raise exception 'Invalid provider event' using errcode = '22023';
  end if;

  select * into delivery from public.signature_email_deliveries
  where provider_message_id = target_provider_message_id
  order by created_at desc limit 1 for update;
  if not found then return 'unmatched'; end if;

  insert into public.signature_email_provider_events(provider_event_id,delivery_id,event_type)
  values (target_provider_event_id,delivery.id,target_event_type)
  on conflict (provider_event_id) do nothing;
  if not found then return delivery.status; end if;

  next_status := case target_event_type
    when 'email.delivered' then 'delivered'
    when 'email.delivery_delayed' then 'delivery_delayed'
    when 'email.bounced' then 'bounced'
    when 'email.complained' then 'complained'
  end;
  audit_event := case target_event_type
    when 'email.delivered' then 'signature_invitation.email_delivered'
    when 'email.delivery_delayed' then 'signature_invitation.email_delayed'
    when 'email.bounced' then 'signature_invitation.email_bounced'
    else 'signature_invitation.email_complained'
  end;

  if delivery.status not in ('bounced','complained','failed','cancelled')
     and not (delivery.status = 'delivered' and target_event_type = 'email.delivery_delayed') then
    update public.signature_email_deliveries
    set status = next_status, updated_at = now(),
        last_error_code = case when target_event_type in ('email.bounced','email.complained') then target_event_type else null end
    where id = delivery.id;
    insert into public.signature_events(
      organization_id,signature_request_id,signer_id,event_type,metadata
    ) values (
      delivery.organization_id,delivery.signature_request_id,delivery.signer_id,audit_event,
      jsonb_build_object('delivery_id',delivery.id,'provider_event_id',target_provider_event_id)
    );
  end if;
  return next_status;
end;
$$;
revoke all on function public.record_signature_email_provider_event(text,text,text) from public, anon, authenticated;
grant execute on function public.record_signature_email_provider_event(text,text,text) to service_role;
