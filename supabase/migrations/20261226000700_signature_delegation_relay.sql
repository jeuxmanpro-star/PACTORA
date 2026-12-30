-- RELAY: one-hop, consented delegation of an outstanding signature participant.
-- Tenant-safe composite reference required by the participant foreign key.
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

-- This migration is intentionally separate from LOCUS and never changes main directly.
-- The original token is invalidated; the replacement signer receives a fresh token.

create table public.signature_delegations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  envelope_id uuid not null,
  participant_id uuid not null,
  delegator_name text not null check (char_length(trim(delegator_name)) between 1 and 160),
  delegator_email text not null check (delegator_email=lower(trim(delegator_email)) and char_length(delegator_email) between 3 and 254),
  delegator_token_hash text not null check (delegator_token_hash ~ '^[a-f0-9]{64}$'),
  delegate_name text not null check (char_length(trim(delegate_name)) between 1 and 160),
  delegate_email text not null check (delegate_email=lower(trim(delegate_email)) and char_length(delegate_email) between 3 and 254),
  delegate_token_hash text not null check (delegate_token_hash ~ '^[a-f0-9]{64}$'),
  reason text not null check (char_length(trim(reason)) between 10 and 500),
  consent_text text not null check (char_length(trim(consent_text)) between 20 and 1000),
  delegated_at timestamptz not null default now(),
  constraint signature_delegations_envelope_fk
    foreign key(envelope_id,organization_id)
    references public.signature_envelopes(id,organization_id) on delete restrict,
  constraint signature_delegations_participant_fk
    foreign key(participant_id,envelope_id,organization_id)
    references public.signature_participants(id,envelope_id,organization_id) on delete restrict,
  constraint signature_delegations_participant_unique unique(participant_id),
  constraint signature_delegations_email_diff check(delegator_email<>delegate_email),
  constraint signature_delegations_hash_diff check(delegator_token_hash<>delegate_token_hash)
);
create index signature_delegations_org_recent
  on public.signature_delegations(organization_id,delegated_at desc);

alter table public.signature_delegations enable row level security;
grant select on public.signature_delegations to authenticated;
create policy signature_delegations_manager_read
  on public.signature_delegations for select to authenticated
  using(public.can_manage_org(organization_id));

alter table public.signature_events drop constraint if exists signature_events_type;
alter table public.signature_events add constraint signature_events_type
  check(event_type in (
    'created','sent','viewed','signed','declined','revoked','expired',
    'certificate_generated','delegated','location_captured'
  ));

create or replace function public.delegate_public_signature(
  provided_token text,
  provided_delegate_name text,
  provided_delegate_email text,
  provided_reason text,
  provided_consent text,
  provided_new_token_hash text
)
returns uuid
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  old_token_digest text;
  participant public.signature_participants%rowtype;
  envelope public.signature_envelopes%rowtype;
  delegation_id uuid;
  new_email text;
  new_name text;
begin
  if provided_token is null or char_length(provided_token)<32 or char_length(provided_token)>200 then
    raise exception 'Invalid signing token' using errcode='22023';
  end if;
  new_email:=lower(trim(provided_delegate_email));
  new_name:=trim(provided_delegate_name);
  if new_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or char_length(new_email)>254 then
    raise exception 'Invalid delegate email' using errcode='22023';
  end if;
  if char_length(new_name) not between 1 and 160 then
    raise exception 'Invalid delegate name' using errcode='22023';
  end if;
  if provided_reason is null or char_length(trim(provided_reason)) not between 10 and 500 then
    raise exception 'A delegation reason is required' using errcode='22023';
  end if;
  if provided_consent is null or char_length(trim(provided_consent)) not between 20 and 1000 then
    raise exception 'Explicit delegation consent is required' using errcode='22023';
  end if;
  if provided_new_token_hash is null or provided_new_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid replacement token digest' using errcode='22023';
  end if;

  old_token_digest:=encode(digest(provided_token,'sha256'),'hex');
  select * into participant
  from public.signature_participants
  where token_hash=old_token_digest
  for update;
  if not found or participant.status not in ('pending','viewed') then
    raise exception 'Signing request unavailable' using errcode='42501';
  end if;
  if new_email=participant.email then
    raise exception 'A signer cannot delegate to the same email address' using errcode='22023';
  end if;
  if exists(select 1 from public.signature_delegations d where d.participant_id=participant.id) then
    raise exception 'This signature has already been delegated once' using errcode='23514';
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

  insert into public.signature_delegations(
    organization_id,envelope_id,participant_id,
    delegator_name,delegator_email,delegator_token_hash,
    delegate_name,delegate_email,delegate_token_hash,reason,consent_text
  ) values (
    envelope.organization_id,envelope.id,participant.id,
    participant.display_name,participant.email,participant.token_hash,
    new_name,new_email,provided_new_token_hash,trim(provided_reason),trim(provided_consent)
  ) returning id into delegation_id;

  update public.signature_participants
  set display_name=new_name,
      email=new_email,
      token_hash=provided_new_token_hash,
      status='pending',
      viewed_at=null
  where id=participant.id;

  insert into public.signature_events(envelope_id,participant_id,event_type,metadata)
  values(envelope.id,participant.id,'delegated',jsonb_build_object(
    'delegation_id',delegation_id,
    'delegator_name',participant.display_name,
    'delegator_email',participant.email,
    'delegate_name',new_name,
    'delegate_email',new_email,
    'reason',trim(provided_reason)
  ));

  return delegation_id;
end;
$$;

revoke all on function public.delegate_public_signature(text,text,text,text,text,text) from public;
grant execute on function public.delegate_public_signature(text,text,text,text,text,text) to anon,authenticated;

create or replace function public.reject_signature_delegation_mutation()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  raise exception 'RELAY delegation evidence is immutable' using errcode='55000';
end;
$$;
revoke all on function public.reject_signature_delegation_mutation() from public;
create trigger signature_delegations_immutable
  before update or delete on public.signature_delegations
  for each row execute function public.reject_signature_delegation_mutation();

comment on table public.signature_delegations is
  'Append-only record of a one-hop signature delegation explicitly requested through the original signer token. The delegate receives a new token; the original token is invalidated.';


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
