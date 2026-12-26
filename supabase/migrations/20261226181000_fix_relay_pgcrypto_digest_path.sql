-- The pgcrypto extension is installed in the dedicated extensions schema.
-- Qualify digest explicitly so the hardened function search_path stays minimal.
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

  old_token_digest:=encode(extensions.digest(convert_to(provided_token,'UTF8'),'sha256'),'hex');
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
