-- Authenticated provider callback inbox and atomic KYB decision application.
create table public.organization_verification_provider_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  provider_key text not null check (provider_key ~ '^[a-z0-9_-]{3,60}$'),
  provider_event_id text not null check (char_length(provider_event_id) between 8 and 180),
  provider_subject text not null check (char_length(provider_subject) between 1 and 180),
  profile_submitted_at timestamptz not null,
  decision text not null check (decision in ('verified','rejected','needs_information')),
  assurance_level text not null check (assurance_level in ('basic','substantial','high','unknown')),
  reason_code text,
  checked_at timestamptz not null,
  evidence_sha256 text not null check (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  payload_sha256 text not null check (payload_sha256 ~ '^[a-f0-9]{64}$'),
  received_at timestamptz not null default now(),
  constraint organization_verification_provider_event_unique unique(provider_key, provider_event_id)
);
create index organization_verification_provider_events_org_idx
  on public.organization_verification_provider_events(organization_id, received_at desc);

alter table public.organization_verification_provider_events enable row level security;
revoke all on public.organization_verification_provider_events from public, anon, authenticated, service_role;
grant select on public.organization_verification_provider_events to authenticated;
create policy organization_verification_provider_events_admin_read
on public.organization_verification_provider_events for select to authenticated
using (public.is_org_admin(organization_id));

create or replace function public.prevent_organization_verification_provider_event_mutation()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin raise exception 'Provider verification events are append-only' using errcode = '55000'; end;
$$;
create trigger organization_verification_provider_events_immutable
before update or delete on public.organization_verification_provider_events
for each row execute function public.prevent_organization_verification_provider_event_mutation();

create or replace function public.apply_organization_verification_provider_event(
  target_organization_id uuid,
  target_provider_key text,
  target_provider_event_id text,
  target_provider_subject text,
  target_profile_submitted_at timestamptz,
  target_decision text,
  target_assurance_level text,
  target_reason_code text,
  target_checked_at timestamptz,
  target_evidence_sha256 text,
  target_payload_sha256 text
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  profile_row public.organization_verification_profiles%rowtype;
  prior_event public.organization_verification_provider_events%rowtype;
  mapped_event text;
begin
  if actor_role <> 'service_role' then
    raise exception 'Trusted provider gateway only' using errcode = '42501';
  end if;
  if target_provider_key <> 'generic_hmac_v1'
     or target_provider_event_id is null or char_length(target_provider_event_id) not between 8 and 180
     or target_provider_subject is null or char_length(target_provider_subject) not between 1 and 180
     or target_decision not in ('verified','rejected','needs_information')
     or target_assurance_level not in ('basic','substantial','high','unknown')
     or target_evidence_sha256 !~ '^[a-f0-9]{64}$'
     or target_payload_sha256 !~ '^[a-f0-9]{64}$'
     or target_checked_at > now() + interval '5 minutes'
     or target_checked_at < now() - interval '30 days' then
    raise exception 'Invalid normalized provider event' using errcode = '22023';
  end if;

  select * into prior_event
  from public.organization_verification_provider_events
  where provider_key = target_provider_key and provider_event_id = target_provider_event_id;

  if found then
    if prior_event.payload_sha256 <> target_payload_sha256
       or prior_event.organization_id <> target_organization_id then
      raise exception 'Provider event identifier was reused with different content' using errcode = '22000';
    end if;
    return 'duplicate';
  end if;

  select * into profile_row
  from public.organization_verification_profiles
  where organization_id = target_organization_id
  for update;

  if not found or profile_row.verification_status <> 'submitted'
     or profile_row.submitted_at is distinct from target_profile_submitted_at then
    raise exception 'No matching submitted profile version' using errcode = 'P0002';
  end if;

  insert into public.organization_verification_provider_events(
    organization_id, provider_key, provider_event_id, provider_subject,
    profile_submitted_at, decision, assurance_level, reason_code,
    checked_at, evidence_sha256, payload_sha256
  ) values (
    target_organization_id, target_provider_key, target_provider_event_id,
    target_provider_subject, target_profile_submitted_at, target_decision,
    target_assurance_level, nullif(target_reason_code, ''), target_checked_at,
    target_evidence_sha256, target_payload_sha256
  );

  update public.organization_verification_profiles
  set verification_status = target_decision,
      reviewed_at = target_checked_at,
      review_reference = target_provider_event_id,
      provider_key = target_provider_key,
      provider_subject = target_provider_subject,
      provider_verified_at = case when target_decision = 'verified' then target_checked_at else null end,
      provider_evidence_sha256 = target_evidence_sha256,
      updated_at = now()
  where organization_id = target_organization_id;

  mapped_event := case target_decision
    when 'verified' then 'verified'
    when 'rejected' then 'rejected'
    when 'needs_information' then 'information_requested'
  end;

  insert into public.organization_verification_events(
    organization_id, actor_user_id, event_type, status_before, status_after, metadata
  ) values (
    target_organization_id, null, mapped_event, 'submitted', target_decision,
    jsonb_build_object(
      'provider_key', target_provider_key,
      'provider_event_id', target_provider_event_id,
      'assurance_level', target_assurance_level,
      'reason_code', nullif(target_reason_code, ''),
      'evidence_sha256', target_evidence_sha256,
      'payload_sha256', target_payload_sha256,
      'checked_at', target_checked_at
    )
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, null, 'organization.verification.provider_decision',
    'organization_verification_profile', target_organization_id,
    jsonb_build_object('provider_key', target_provider_key, 'decision', target_decision,
      'provider_event_id', target_provider_event_id, 'evidence_sha256', target_evidence_sha256)
  );

  return 'recorded';
end;
$$;

revoke all on function public.apply_organization_verification_provider_event(uuid,text,text,text,timestamptz,text,text,text,timestamptz,text,text) from public, anon, authenticated;
grant execute on function public.apply_organization_verification_provider_event(uuid,text,text,text,timestamptz,text,text,text,timestamptz,text,text) to service_role;
