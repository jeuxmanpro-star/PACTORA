-- Encrypted, retryable e-mail delivery for Pactora Sign invitations.
-- Raw bearer invitation URLs are never stored in plaintext.

create table public.signature_email_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  signature_request_id uuid not null,
  signer_id uuid not null,
  recipient_email text not null check (recipient_email = lower(recipient_email)),
  encrypted_payload text not null check (char_length(encrypted_payload) between 40 and 20000),
  status text not null default 'queued'
    check (status in ('queued','sending','retry_wait','sent','failed','cancelled')),
  attempts integer not null default 0 check (attempts between 0 and 5),
  max_attempts integer not null default 5 check (max_attempts = 5),
  next_attempt_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  sent_at timestamptz,
  provider_message_id text,
  last_error_code text check (last_error_code is null or last_error_code ~ '^[a-z0-9_.-]{1,80}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (signature_request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, signature_request_id, organization_id)
    references public.signature_signers(id, signature_request_id, organization_id) on delete restrict,
  check ((status = 'sent' and sent_at is not null and provider_message_id is not null)
    or (status <> 'sent' and sent_at is null))
);
create index signature_email_delivery_due_idx
  on public.signature_email_deliveries(next_attempt_at, created_at)
  where status in ('queued','retry_wait');
create index signature_email_delivery_signer_idx
  on public.signature_email_deliveries(signer_id, created_at desc);
create unique index signature_email_delivery_one_active_idx
  on public.signature_email_deliveries(signer_id)
  where status in ('queued','sending','retry_wait');

alter table public.signature_email_deliveries enable row level security;
revoke all on public.signature_email_deliveries from anon, authenticated;
grant select on public.signature_email_deliveries to authenticated;
create policy signature_email_delivery_select_managers
on public.signature_email_deliveries for select to authenticated
using (public.can_manage_org(organization_id));

alter table public.signature_events drop constraint signature_events_event_type_check;
alter table public.signature_events add constraint signature_events_event_type_check
check (event_type in (
  'signature_request.created','signature_signer.added','signature_invitation.viewed',
  'signature_consent.accepted','signature_signer.signed','signature_signer.declined',
  'signature_request.completed','signature_request.declined',
  'signature_invitation.email_queued','signature_invitation.email_sent',
  'signature_invitation.email_failed','signature_invitation.email_retried'
));

create or replace function public.enqueue_signature_invitation_email(
  target_signer_id uuid,
  target_encrypted_payload text
)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  delivery_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_encrypted_payload is null
     or char_length(target_encrypted_payload) not between 40 and 20000 then
    raise exception 'Invalid encrypted delivery payload' using errcode = '22023';
  end if;
  select * into signer_row from public.signature_signers
  where id = target_signer_id and signer_type = 'external' for update;
  if not found or not public.can_manage_org(signer_row.organization_id) then
    raise exception 'Signer not found or manager access required' using errcode = '42501';
  end if;
  select * into request_row from public.signature_requests
  where id = signer_row.signature_request_id and organization_id = signer_row.organization_id
  for update;
  if request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now()
     or signer_row.invitation_expires_at <= now()
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Invitation is no longer deliverable' using errcode = '55000';
  end if;
  if exists (
    select 1 from public.signature_email_deliveries
    where signer_id = signer_row.id and status in ('queued','sending','retry_wait')
  ) then
    raise exception 'An active delivery already exists for this signer' using errcode = '23505';
  end if;
  insert into public.signature_email_deliveries(
    organization_id,signature_request_id,signer_id,recipient_email,encrypted_payload,status
  ) values (
    signer_row.organization_id,signer_row.signature_request_id,signer_row.id,
    signer_row.email,target_encrypted_payload,'awaiting_configuration'
  ) returning id into delivery_id;
  insert into public.signature_events(
    organization_id,signature_request_id,signer_id,event_type,metadata
  ) values (
    signer_row.organization_id,signer_row.signature_request_id,signer_row.id,
    'signature_invitation.email_queued',
    jsonb_build_object('delivery_id',delivery_id,'channel','email')
  );
  return delivery_id;
end;
$$;
revoke all on function public.enqueue_signature_invitation_email(uuid,text) from public, anon;
grant execute on function public.enqueue_signature_invitation_email(uuid,text) to authenticated;

create or replace function public.claim_signature_email_deliveries(target_limit integer default 20)
returns setof public.signature_email_deliveries
language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if target_limit is null or target_limit not between 1 and 50 then
    raise exception 'Invalid batch size' using errcode = '22023';
  end if;

  -- Recover jobs abandoned by a worker crash before claiming new work.
  update public.signature_email_deliveries
  set status = case when attempts >= max_attempts then 'failed' else 'retry_wait' end,
      next_attempt_at = now(),
      last_error_code = 'worker_timeout',
      updated_at = now()
  where status = 'sending' and last_attempt_at < now() - interval '10 minutes';

  update public.signature_email_deliveries d
  set status = 'cancelled', updated_at = now(), last_error_code = 'invitation_not_actionable'
  from public.signature_requests r, public.signature_signers s
  where d.signature_request_id = r.id and d.signer_id = s.id
    and d.status in ('awaiting_configuration','queued','retry_wait')
    and (r.status not in ('pending','partially_signed') or r.expires_at <= now()
      or s.invitation_expires_at <= now() or s.status not in ('pending','viewed'));

  return query
  with candidates as (
    select d.id
    from public.signature_email_deliveries d
    join public.signature_requests r on r.id = d.signature_request_id
    join public.signature_signers s on s.id = d.signer_id
    where d.status in ('queued','retry_wait')
      and d.next_attempt_at <= now()
      and r.status in ('pending','partially_signed') and r.expires_at > now()
      and s.invitation_expires_at > now() and s.status in ('pending','viewed')
    order by d.next_attempt_at,d.created_at
    for update of d skip locked
    limit target_limit
  )
  update public.signature_email_deliveries d
  set status = 'sending', attempts = d.attempts + 1,
      last_attempt_at = now(), updated_at = now()
  from candidates c where d.id = c.id
  returning d.*;
end;
$$;
revoke all on function public.claim_signature_email_deliveries(integer) from public, anon, authenticated;
grant execute on function public.claim_signature_email_deliveries(integer) to service_role;

create or replace function public.complete_signature_email_delivery(
  target_delivery_id uuid,
  target_success boolean,
  target_provider_message_id text default null,
  target_error_code text default null
)
returns text
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  delivery public.signature_email_deliveries%rowtype;
  next_status text;
  retry_delay integer;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  select * into delivery from public.signature_email_deliveries
  where id = target_delivery_id for update;
  if not found then raise exception 'Delivery not found' using errcode = 'P0002'; end if;
  if delivery.status <> 'sending' then return delivery.status; end if;

  if target_success is true then
    if target_provider_message_id is null
       or char_length(target_provider_message_id) not between 1 and 200 then
      raise exception 'Provider message id is required' using errcode = '22023';
    end if;
    next_status := 'sent';
    update public.signature_email_deliveries
    set status = 'sent', sent_at = now(), provider_message_id = target_provider_message_id,
        last_error_code = null, updated_at = now()
    where id = target_delivery_id;
    insert into public.signature_events(
      organization_id,signature_request_id,signer_id,event_type,metadata
    ) values (
      delivery.organization_id,delivery.signature_request_id,delivery.signer_id,
      'signature_invitation.email_sent',
      jsonb_build_object('delivery_id',delivery.id,'provider_message_id',target_provider_message_id)
    );
  else
    next_status := case when delivery.attempts >= delivery.max_attempts then 'failed' else 'retry_wait' end;
    retry_delay := least(3600, 60 * power(2, greatest(0,delivery.attempts - 1))::integer);
    update public.signature_email_deliveries
    set status = next_status,
        next_attempt_at = case when next_status = 'retry_wait' then now() + make_interval(secs => retry_delay) else next_attempt_at end,
        last_error_code = coalesce(nullif(target_error_code,''),'provider_error'),
        updated_at = now()
    where id = target_delivery_id;
    if next_status = 'failed' then
      insert into public.signature_events(
        organization_id,signature_request_id,signer_id,event_type,metadata
      ) values (
        delivery.organization_id,delivery.signature_request_id,delivery.signer_id,
        'signature_invitation.email_failed',
        jsonb_build_object('delivery_id',delivery.id,'attempts',delivery.attempts,'error_code',coalesce(target_error_code,'provider_error'))
      );
    end if;
  end if;
  return next_status;
end;
$$;
revoke all on function public.complete_signature_email_delivery(uuid,boolean,text,text) from public, anon, authenticated;
grant execute on function public.complete_signature_email_delivery(uuid,boolean,text,text) to service_role;

create or replace function public.retry_signature_email_delivery(target_delivery_id uuid)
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
  if previous.status <> 'failed' then
    raise exception 'Only a permanently failed delivery can be retried' using errcode = '55000';
  end if;
  if (select count(*) from public.signature_email_deliveries where signer_id = previous.signer_id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Invitation email retry limit reached' using errcode = '55000';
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
    organization_id,signature_request_id,signer_id,recipient_email,encrypted_payload
  ) values (
    previous.organization_id,previous.signature_request_id,previous.signer_id,
    previous.recipient_email,previous.encrypted_payload
  ) returning id into next_id;
  insert into public.signature_events(
    organization_id,signature_request_id,signer_id,event_type,metadata
  ) values (
    previous.organization_id,previous.signature_request_id,previous.signer_id,
    'signature_invitation.email_retried',
    jsonb_build_object('previous_delivery_id',previous.id,'delivery_id',next_id)
  );
  return next_id;
end;
$$;
revoke all on function public.retry_signature_email_delivery(uuid) from public, anon;
grant execute on function public.retry_signature_email_delivery(uuid) to authenticated;
