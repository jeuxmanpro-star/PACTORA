-- Pactora Sign: tenant-scoped signature envelopes and public signer access.
-- This records an auditable electronic-signature workflow; it does not claim qualified-signature certification.

create table public.signature_envelopes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  document_id uuid not null,
  document_version_id uuid not null,
  title text not null,
  message text,
  status text not null default 'draft',
  signing_order text not null default 'parallel',
  expires_at timestamptz not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  completed_at timestamptz,
  revoked_at timestamptz,
  constraint signature_envelopes_document_fk foreign key(document_id,organization_id)
    references public.documents(id,organization_id) on delete restrict,
  constraint signature_envelopes_version_fk foreign key(document_version_id,organization_id)
    references public.document_versions(id,organization_id) on delete restrict,
  constraint signature_envelopes_title_length check(char_length(trim(title)) between 1 and 200),
  constraint signature_envelopes_message_length check(message is null or char_length(message)<=2000),
  constraint signature_envelopes_status check(status in ('draft','sent','in_progress','completed','expired','revoked')),
  constraint signature_envelopes_order check(signing_order in ('parallel','sequential')),
  constraint signature_envelopes_expiry check(expires_at>created_at),
  constraint signature_envelopes_completion check((status='completed')=(completed_at is not null)),
  constraint signature_envelopes_revocation check((status='revoked')=(revoked_at is not null)),
  unique(id,organization_id)
);
create index signature_envelopes_org_recent on public.signature_envelopes(organization_id,created_at desc);

create table public.signature_participants (
  id uuid primary key default gen_random_uuid(),
  envelope_id uuid not null,
  organization_id uuid not null,
  email text not null,
  display_name text not null,
  signing_order integer not null,
  token_hash text not null unique,
  status text not null default 'pending',
  invited_at timestamptz not null default now(),
  viewed_at timestamptz,
  signed_at timestamptz,
  signed_name text,
  consent_text text,
  signature_method text,
  constraint signature_participants_envelope_fk foreign key(envelope_id,organization_id)
    references public.signature_envelopes(id,organization_id) on delete restrict,
  constraint signature_participants_email check(email=lower(trim(email)) and char_length(email) between 3 and 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'),
  constraint signature_participants_name check(char_length(trim(display_name)) between 1 and 160),
  constraint signature_participants_order check(signing_order between 1 and 20),
  constraint signature_participants_token check(token_hash ~ '^[a-f0-9]{64}$'),
  constraint signature_participants_status check(status in ('pending','viewed','signed','declined','revoked')),
  constraint signature_participants_signature check(
    (status='signed' and signed_at is not null and signed_name is not null and consent_text is not null and signature_method is not null)
    or (status<>'signed' and signed_at is null and signed_name is null and consent_text is null and signature_method is null)
  ),
  unique(envelope_id,email),
  unique(envelope_id,signing_order,id)
);
create index signature_participants_envelope_order on public.signature_participants(envelope_id,signing_order);

create table public.signature_events (
  id uuid primary key default gen_random_uuid(),
  envelope_id uuid not null references public.signature_envelopes(id) on delete restrict,
  participant_id uuid references public.signature_participants(id) on delete restrict,
  event_type text not null,
  actor_user_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  constraint signature_events_type check(event_type in ('created','sent','viewed','signed','declined','revoked','expired')),
  constraint signature_events_metadata check(jsonb_typeof(metadata)='object')
);
create index signature_events_envelope_time on public.signature_events(envelope_id,occurred_at,id);

alter table public.signature_envelopes enable row level security;
alter table public.signature_participants enable row level security;
alter table public.signature_events enable row level security;
grant select on public.signature_envelopes,public.signature_participants,public.signature_events to authenticated;

create policy signature_envelopes_manager_read on public.signature_envelopes
for select to authenticated using(public.can_manage_org(organization_id));
create policy signature_participants_manager_read on public.signature_participants
for select to authenticated using(public.can_manage_org(organization_id));
create policy signature_events_manager_read on public.signature_events
for select to authenticated using(exists(
  select 1 from public.signature_envelopes e
  where e.id=signature_events.envelope_id and public.can_manage_org(e.organization_id)
));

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
  envelope_id uuid;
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
  returning id into envelope_id;
  for item in select value from jsonb_array_elements(target_participants) loop
    participant_email:=lower(trim(item->>'email'));
    participant_name:=trim(item->>'name');
    participant_order:=coalesce((item->>'order')::integer,1);
    participant_token_hash:=item->>'token_hash';
    if participant_email !~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$' or char_length(participant_email)>254 then raise exception 'Invalid participant email' using errcode='22023'; end if;
    if char_length(participant_name) not between 1 and 160 then raise exception 'Invalid participant name' using errcode='22023'; end if;
    if participant_order not between 1 and participant_count then raise exception 'Invalid participant order' using errcode='22023'; end if;
    if participant_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid participant token digest' using errcode='22023'; end if;
    insert into public.signature_participants(envelope_id,organization_id,email,display_name,signing_order,token_hash)
    values(envelope_id,target_organization_id,participant_email,participant_name,participant_order,participant_token_hash);
  end loop;
  if (select count(distinct signing_order) from public.signature_participants p where p.envelope_id=envelope_id)<>participant_count then
    raise exception 'Participant order must be unique and contiguous' using errcode='22023';
  end if;
  insert into public.signature_events(envelope_id,event_type,actor_user_id,metadata)
  values(envelope_id,'created',actor,jsonb_build_object('participant_count',participant_count,'signing_order',target_signing_order,'document_version_id',target_version_id));
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,actor,'signature.envelope_created','signature_envelope',envelope_id,jsonb_build_object('participant_count',participant_count));
  return envelope_id;
end;
$$;

create or replace function public.send_signature_envelope(target_organization_id uuid,target_envelope_id uuid)
returns void
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare actor uuid:=auth.uid(); envelope public.signature_envelopes%rowtype;
begin
  if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_manage_org(target_organization_id) then raise exception 'Manager access required' using errcode='42501'; end if;
  select * into envelope from public.signature_envelopes where id=target_envelope_id and organization_id=target_organization_id for update;
  if not found or envelope.status<>'draft' then raise exception 'Envelope is not sendable' using errcode='23514'; end if;
  if not exists(select 1 from public.signature_participants where envelope_id=envelope.id) then raise exception 'Envelope has no participants' using errcode='23514'; end if;
  update public.signature_envelopes set status='sent',sent_at=now() where id=envelope.id;
  insert into public.signature_events(envelope_id,event_type,actor_user_id) values(envelope.id,'sent',actor);
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id)
  values(target_organization_id,actor,'signature.envelope_sent','signature_envelope',envelope.id);
end;
$$;

create or replace function public.get_public_signature_request(provided_token text)
returns table(envelope_id uuid,title text,message text,document_title text,signer_name text,signer_email text,status text,expires_at timestamptz,can_sign boolean)
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare token_digest text;
begin
  if provided_token is null or char_length(provided_token)<32 or char_length(provided_token)>200 then return; end if;
  token_digest:=encode(digest(provided_token,'sha256'),'hex');
  return query
  select e.id,e.title,e.message,d.title,p.display_name,p.email,p.status,e.expires_at,
    (e.status in ('sent','in_progress') and e.expires_at>now() and p.status in ('pending','viewed')
      and (e.signing_order='parallel' or p.signing_order=(select min(p2.signing_order) from public.signature_participants p2 where p2.envelope_id=e.id and p2.status<>'signed')))
  from public.signature_participants p
  join public.signature_envelopes e on e.id=p.envelope_id
  join public.documents d on d.id=e.document_id
  where p.token_hash=token_digest and e.status in ('sent','in_progress');
end;
$$;

create or replace function public.record_public_signature(provided_token text,provided_name text,provided_consent text)
returns uuid
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare token_digest text; participant public.signature_participants%rowtype; envelope public.signature_envelopes%rowtype; remaining integer;
begin
  if provided_token is null or char_length(provided_token)<32 or char_length(provided_token)>200 then raise exception 'Invalid signing token' using errcode='22023'; end if;
  if provided_name is null or char_length(trim(provided_name)) not between 1 and 160 then raise exception 'Signer name is required' using errcode='22023'; end if;
  if provided_consent is null or char_length(trim(provided_consent)) not between 20 and 1000 then raise exception 'Explicit consent is required' using errcode='22023'; end if;
  token_digest:=encode(digest(provided_token,'sha256'),'hex');
  select * into participant from public.signature_participants where token_hash=token_digest for update;
  if not found or participant.status not in ('pending','viewed') then raise exception 'Signing request unavailable' using errcode='42501'; end if;
  select * into envelope from public.signature_envelopes where id=participant.envelope_id for update;
  if envelope.status not in ('sent','in_progress') or envelope.expires_at<=now() then raise exception 'Signing request expired or closed' using errcode='23514'; end if;
  if envelope.signing_order='sequential' and participant.signing_order<>(select min(p.signing_order) from public.signature_participants p where p.envelope_id=envelope.id and p.status<>'signed') then raise exception 'Previous signers must complete first' using errcode='23514'; end if;
  update public.signature_participants set status='signed',signed_at=now(),signed_name=trim(provided_name),consent_text=trim(provided_consent),signature_method='typed_name_and_explicit_consent'
  where id=participant.id;
  insert into public.signature_events(envelope_id,participant_id,event_type,metadata)
  values(envelope.id,participant.id,'signed',jsonb_build_object('signer_name',trim(provided_name),'method','typed_name_and_explicit_consent'));
  select count(*) into remaining from public.signature_participants where envelope_id=envelope.id and status<>'signed';
  if remaining=0 then
    update public.signature_envelopes set status='completed',completed_at=now() where id=envelope.id;
  else
    update public.signature_envelopes set status='in_progress' where id=envelope.id;
  end if;
  return envelope.id;
end;
$$;

create or replace function public.revoke_signature_envelope(target_organization_id uuid,target_envelope_id uuid)
returns void
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare actor uuid:=auth.uid(); envelope public.signature_envelopes%rowtype;
begin
  if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_manage_org(target_organization_id) then raise exception 'Manager access required' using errcode='42501'; end if;
  select * into envelope from public.signature_envelopes where id=target_envelope_id and organization_id=target_organization_id for update;
  if not found or envelope.status not in ('draft','sent','in_progress') then raise exception 'Envelope cannot be revoked' using errcode='23514'; end if;
  update public.signature_envelopes set status='revoked',revoked_at=now() where id=envelope.id;
  update public.signature_participants set status='revoked' where envelope_id=envelope.id and status in ('pending','viewed');
  insert into public.signature_events(envelope_id,event_type,actor_user_id) values(envelope.id,'revoked',actor);
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id)
  values(target_organization_id,actor,'signature.envelope_revoked','signature_envelope',envelope.id);
end;
$$;

-- Only managers may operate the internal lifecycle. Public RPCs expose only token-scoped
-- request metadata and the explicit signing action; raw invitation tokens are never stored.
revoke all on function public.create_signature_envelope(uuid,uuid,uuid,text,text,timestamptz,text,jsonb) from public;
revoke all on function public.send_signature_envelope(uuid,uuid) from public;
revoke all on function public.revoke_signature_envelope(uuid,uuid) from public;
grant execute on function public.create_signature_envelope(uuid,uuid,uuid,text,text,timestamptz,text,jsonb) to authenticated;
grant execute on function public.send_signature_envelope(uuid,uuid) to authenticated;
grant execute on function public.revoke_signature_envelope(uuid,uuid) to authenticated;
revoke all on function public.get_public_signature_request(text) from public;
revoke all on function public.record_public_signature(text,text,text) from public;
grant execute on function public.get_public_signature_request(text) to anon,authenticated;
grant execute on function public.record_public_signature(text,text,text) to anon,authenticated;

-- Signature records and their event ledger are append-only except controlled state transitions above.
create or replace function public.reject_signature_evidence_mutation()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin raise exception 'Signature evidence is immutable' using errcode='55000'; end;
$$;
revoke all on function public.reject_signature_evidence_mutation() from public;
create trigger signature_events_immutable before update or delete on public.signature_events
for each row execute function public.reject_signature_evidence_mutation();
