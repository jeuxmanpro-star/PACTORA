-- LOCUS: optional, explicit-consent location evidence for public signature participants.
do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='signature_participants_id_envelope_org_unique'
      and conrelid='public.signature_participants'::regclass
  ) then
    alter table public.signature_participants
      add constraint signature_participants_id_envelope_org_unique
      unique(id,envelope_id,organization_id);
  end if;
end;
$migration$;

-- Coordinates are user-agent supplied and are NOT proof of physical presence or identity.

create table public.signature_location_evidence (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  envelope_id uuid not null,
  participant_id uuid not null,
  consent_version text not null default 'locus-v1' check (consent_version = 'locus-v1'),
  consent_text text not null check (char_length(trim(consent_text)) between 20 and 1000),
  source text not null default 'browser_geolocation' check (source = 'browser_geolocation'),
  latitude numeric(9,6) not null check (latitude between -90 and 90),
  longitude numeric(9,6) not null check (longitude between -180 and 180),
  accuracy_meters numeric(10,2) not null check (accuracy_meters > 0 and accuracy_meters <= 10000),
  captured_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  constraint signature_location_evidence_envelope_fk
    foreign key (envelope_id, organization_id)
    references public.signature_envelopes(id, organization_id) on delete restrict,
  constraint signature_location_evidence_participant_fk
    foreign key (participant_id,envelope_id,organization_id)
    references public.signature_participants(id,envelope_id,organization_id) on delete restrict,
  constraint signature_location_evidence_participant_unique unique (participant_id),
  constraint signature_location_evidence_id_org_unique unique (id, organization_id),
  constraint signature_location_evidence_capture_window
    check (captured_at <= recorded_at + interval '1 minute'
      and captured_at >= recorded_at - interval '15 minutes')
);

create index signature_location_evidence_org_recent
  on public.signature_location_evidence(organization_id, recorded_at desc);

alter table public.signature_location_evidence enable row level security;
grant select on public.signature_location_evidence to authenticated;
create policy signature_location_evidence_manager_read
  on public.signature_location_evidence
  for select to authenticated
  using (public.can_manage_org(organization_id));

alter table public.signature_events drop constraint if exists signature_events_type;
alter table public.signature_events add constraint signature_events_type
  check (event_type in (
    'created','sent','viewed','signed','declined','revoked','expired',
    'certificate_generated','location_captured','delegated'
  ));

create or replace function public.record_public_signature_location(
  provided_token text,
  provided_consent text,
  provided_latitude numeric,
  provided_longitude numeric,
  provided_accuracy_meters numeric,
  provided_captured_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  token_digest text;
  participant public.signature_participants%rowtype;
  envelope public.signature_envelopes%rowtype;
  evidence_id uuid;
begin
  if provided_token is null or char_length(provided_token)<32 or char_length(provided_token)>200 then
    raise exception 'Invalid signing token' using errcode='22023';
  end if;
  if provided_consent is null or char_length(trim(provided_consent)) not between 20 and 1000 then
    raise exception 'Explicit location consent is required' using errcode='22023';
  end if;
  if provided_latitude is null or provided_latitude not between -90 and 90
    or provided_longitude is null or provided_longitude not between -180 and 180 then
    raise exception 'Invalid location coordinates' using errcode='22023';
  end if;
  if provided_accuracy_meters is null or provided_accuracy_meters <= 0
    or provided_accuracy_meters > 10000 then
    raise exception 'Invalid location accuracy' using errcode='22023';
  end if;
  if provided_captured_at is null
    or provided_captured_at > now() + interval '1 minute'
    or provided_captured_at < now() - interval '15 minutes' then
    raise exception 'Location capture is too old or has an invalid timestamp' using errcode='22023';
  end if;

  token_digest := encode(digest(provided_token,'sha256'),'hex');
  select * into participant
  from public.signature_participants
  where token_hash=token_digest
  for update;
  if not found or participant.status not in ('pending','viewed') then
    raise exception 'Signing request unavailable' using errcode='42501';
  end if;

  select * into envelope
  from public.signature_envelopes
  where id=participant.envelope_id
  for update;
  if not found or envelope.status not in ('sent','in_progress') or envelope.expires_at<=now() then
    raise exception 'Signing request expired or closed' using errcode='23514';
  end if;
  if envelope.signing_order='sequential' and participant.signing_order<>(
    select min(p.signing_order) from public.signature_participants p
    where p.envelope_id=envelope.id and p.status<>'signed'
  ) then
    raise exception 'Previous signers must complete first' using errcode='23514';
  end if;

  insert into public.signature_location_evidence(
    organization_id,envelope_id,participant_id,consent_text,
    latitude,longitude,accuracy_meters,captured_at
  ) values (
    envelope.organization_id,envelope.id,participant.id,trim(provided_consent),
    provided_latitude,provided_longitude,provided_accuracy_meters,provided_captured_at
  ) on conflict (participant_id) do nothing
    returning id into evidence_id;

  if evidence_id is not null then
    insert into public.signature_events(envelope_id,participant_id,event_type,metadata)
    values(envelope.id,participant.id,'location_captured',jsonb_build_object(
      'location_evidence_id',evidence_id,
      'consent_version','locus-v1',
      'source','browser_geolocation',
      'accuracy_meters',provided_accuracy_meters,
      'captured_at',provided_captured_at
    ));
  else
    -- Idempotent retry: retain the first consented capture, never overwrite it.
    select id into evidence_id
    from public.signature_location_evidence
    where participant_id=participant.id;
  end if;

  return evidence_id;
end;
$$;

revoke all on function public.record_public_signature_location(text,text,numeric,numeric,numeric,timestamptz) from public;
grant execute on function public.record_public_signature_location(text,text,numeric,numeric,numeric,timestamptz) to anon,authenticated;

create or replace function public.reject_signature_location_evidence_mutation()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  raise exception 'LOCUS evidence is immutable' using errcode='55000';
end;
$$;
revoke all on function public.reject_signature_location_evidence_mutation() from public;
create trigger signature_location_evidence_immutable
  before update or delete on public.signature_location_evidence
  for each row execute function public.reject_signature_location_evidence_mutation();

comment on table public.signature_location_evidence is
  'Optional location evidence captured only after explicit signer consent. Browser coordinates are self-reported device data, not proof of physical presence or identity.';


-- Correct the pre-existing ambiguous envelope_id PL/pgSQL variable.
create or replace function public.create_signature_envelope(
  target_organization_id uuid,
  target_document_id uuid,
  target_version_id uuid,
  target_title text,
  target_message text,
  target_expires_at timestamptz,
  target_signing_order text,
  target_participants jsonb
)
returns uuid
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  actor uuid:=auth.uid();
  created_envelope_id uuid;
  item jsonb;
  participant_count integer;
  participant_email text;
  participant_name text;
  participant_order integer;
  participant_token_hash text;
begin
  if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_manage_org(target_organization_id) then raise exception 'Manager access required' using errcode='42501'; end if;
  if target_title is null or char_length(trim(target_title)) not between 1 and 200 then raise exception 'Invalid envelope title' using errcode='22023'; end if;
  if target_message is not null and char_length(target_message)>2000 then raise exception 'Message too long' using errcode='22023'; end if;
  if target_signing_order not in ('parallel','sequential') then raise exception 'Invalid signing order' using errcode='22023'; end if;
  if target_expires_at<=now() or target_expires_at>now()+interval '90 days' then raise exception 'Expiry must be within 90 days' using errcode='22023'; end if;
  if jsonb_typeof(target_participants)<>'array' then raise exception 'Participants must be an array' using errcode='22023'; end if;
  participant_count:=jsonb_array_length(target_participants);
  if participant_count<1 or participant_count>20 then raise exception 'An envelope requires 1 to 20 participants' using errcode='22023'; end if;
  if not exists(select 1 from public.documents d join public.document_versions v on v.document_id=d.id and v.organization_id=d.organization_id where d.id=target_document_id and d.organization_id=target_organization_id and d.status='active' and v.id=target_version_id) then
    raise exception 'Active document version not found in organization' using errcode='23503';
  end if;
  insert into public.signature_envelopes(organization_id,document_id,document_version_id,title,message,signing_order,expires_at,created_by)
  values(target_organization_id,target_document_id,target_version_id,trim(target_title),nullif(trim(target_message),''),target_signing_order,target_expires_at,actor)
  returning id into created_envelope_id;
  for item in select value from jsonb_array_elements(target_participants) loop
    participant_email:=lower(trim(item->>'email'));
    participant_name:=trim(item->>'name');
    participant_order:=coalesce((item->>'order')::integer,1);
    participant_token_hash:=item->>'token_hash';
    if participant_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(participant_email)>254 then raise exception 'Invalid participant email' using errcode='22023'; end if;
    if char_length(participant_name) not between 1 and 160 then raise exception 'Invalid participant name' using errcode='22023'; end if;
    if participant_order not between 1 and participant_count then raise exception 'Invalid participant order' using errcode='22023'; end if;
    if participant_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid participant token digest' using errcode='22023'; end if;
    insert into public.signature_participants(envelope_id,organization_id,email,display_name,signing_order,token_hash)
    values(created_envelope_id,target_organization_id,participant_email,participant_name,participant_order,participant_token_hash);
  end loop;
  if (select count(distinct signing_order) from public.signature_participants p where p.envelope_id=created_envelope_id)<>participant_count then
    raise exception 'Participant order must be unique and contiguous' using errcode='22023';
  end if;
  insert into public.signature_events(envelope_id,event_type,actor_user_id,metadata)
  values(created_envelope_id,'created',actor,jsonb_build_object('participant_count',participant_count,'signing_order',target_signing_order,'document_version_id',target_version_id));
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,actor,'signature.envelope_created','signature_envelope',created_envelope_id,jsonb_build_object('participant_count',participant_count));
  return created_envelope_id;
end;
$$;


-- The location evidence and signature transition must commit or roll back together.
-- A failed signature must never leave a standalone location record behind.
create or replace function public.record_public_signature_with_optional_location(
  provided_token text,
  provided_name text,
  provided_signature_consent text,
  provided_location_consent text,
  provided_latitude numeric,
  provided_longitude numeric,
  provided_accuracy_meters numeric,
  provided_captured_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  has_location_payload boolean;
begin
  has_location_payload :=
    provided_location_consent is not null
    or provided_latitude is not null
    or provided_longitude is not null
    or provided_accuracy_meters is not null
    or provided_captured_at is not null;

  if has_location_payload then
    if provided_location_consent is null
      or provided_latitude is null
      or provided_longitude is null
      or provided_accuracy_meters is null
      or provided_captured_at is null then
      raise exception 'Incomplete optional location evidence' using errcode='22023';
    end if;

    perform public.record_public_signature_location(
      provided_token,
      provided_location_consent,
      provided_latitude,
      provided_longitude,
      provided_accuracy_meters,
      provided_captured_at
    );
  end if;

  -- Both RPC calls execute inside this function's transaction. If signing fails,
  -- PostgreSQL rolls back the location insert and its event as well.
  return public.record_public_signature(
    provided_token,
    provided_name,
    provided_signature_consent
  );
end;
$$;

revoke all on function public.record_public_signature_with_optional_location(
  text,text,text,text,numeric,numeric,numeric,timestamptz
) from public;
grant execute on function public.record_public_signature_with_optional_location(
  text,text,text,text,numeric,numeric,numeric,timestamptz
) to anon,authenticated;
