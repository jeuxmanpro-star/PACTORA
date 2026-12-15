-- External signer invitation redemption and consent-backed typed signature.
-- The bearer token is supplied only at request time; only its SHA-256 digest is stored.

alter table public.signature_requests
  drop constraint signature_requests_status_check;
alter table public.signature_requests
  add constraint signature_requests_status_check
  check (status in ('pending','partially_signed','completed','declined','cancelled','expired'));

alter table public.signature_signers
  add column consented_at timestamptz,
  add column consent_version text,
  add column typed_signature_name text,
  add column declined_at timestamptz;

alter table public.signature_signers
  add constraint signature_signers_external_token_required
    check (signer_type <> 'external' or (invitation_token_hash is not null and invitation_expires_at is not null)),
  add constraint signature_signers_declined_at_check
  check ((status = 'declined' and declined_at is not null) or (status <> 'declined' and declined_at is null)),
  add constraint signature_signers_typed_signature_check
  check (
    (status = 'signed'
      and consented_at is not null
      and consent_version is not null
      and typed_signature_name is not null
      and signed_at is not null)
    or
    (status <> 'signed'
      and consented_at is null
      and consent_version is null
      and typed_signature_name is null)
  );

create unique index signature_signers_invitation_hash_uidx
  on public.signature_signers(invitation_token_hash)
  where invitation_token_hash is not null;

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
    'signature_request.declined'
  ));

create or replace function public.respond_to_signature_invitation(
  raw_invitation_token text,
  signer_action text,
  typed_name text default null,
  consent_accepted boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  token_digest text;
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  normalized_name text;
  next_request_status text;
  now_at timestamptz := now();
begin
  if raw_invitation_token is null
     or signer_action is null
     or char_length(raw_invitation_token) < 32
     or char_length(raw_invitation_token) > 256
     or signer_action not in ('view','sign','decline') then
    raise exception 'Invalid invitation action' using errcode = '22023';
  end if;

  token_digest := encode(public.digest(raw_invitation_token, 'sha256'), 'hex');

  select s.* into signer_row
  from public.signature_signers s
  where s.invitation_token_hash = token_digest
    and s.signer_type = 'external'
  for update;

  if not found then
    raise exception 'Invitation is invalid or no longer available' using errcode = 'P0002';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = signer_row.signature_request_id
    and r.organization_id = signer_row.organization_id
  for update;

  if request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now_at
     or signer_row.invitation_expires_at <= now_at
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Invitation has expired or is no longer actionable' using errcode = '55000';
  end if;

  if signer_action = 'view' then
    if signer_row.status = 'pending' then
      update public.signature_signers
      set status = 'viewed'
      where id = signer_row.id;
      insert into public.signature_events(
        organization_id, signature_request_id, signer_id, event_type, metadata
      ) values (
        signer_row.organization_id, signer_row.signature_request_id, signer_row.id,
        'signature_invitation.viewed', jsonb_build_object('channel','public_invitation')
      );
    end if;
    return jsonb_build_object(
      'result','viewed',
      'signer_status','viewed',
      'request_status',request_row.status,
      'document_sha256',request_row.document_sha256,
      'document_id',request_row.document_id,
      'document_version_id',request_row.document_version_id,
      'signer_name',signer_row.display_name,
      'signing_order',signer_row.signing_order,
      'can_sign_now',not exists (
        select 1 from public.signature_signers earlier
        where earlier.signature_request_id = signer_row.signature_request_id
          and earlier.signing_order < signer_row.signing_order
          and earlier.status <> 'signed'
      )
    );
  end if;

  if signer_action = 'sign' then
    normalized_name := nullif(btrim(typed_name), '');
    if consent_accepted is not true
       or normalized_name is null
       or lower(normalized_name) <> lower(signer_row.display_name) then
      raise exception 'Explicit consent and a matching typed name are required' using errcode = '22023';
    end if;

    if exists (
      select 1
      from public.signature_signers earlier
      where earlier.signature_request_id = signer_row.signature_request_id
        and earlier.signing_order < signer_row.signing_order
        and earlier.status <> 'signed'
    ) then
      raise exception 'Earlier signers must complete before this signer can sign' using errcode = '55000';
    end if;

    update public.signature_signers
    set status = 'signed',
        signed_at = now_at,
        consented_at = now_at,
        consent_version = 'pactora-sign-consent-v1',
        typed_signature_name = normalized_name
    where id = signer_row.id;

    insert into public.signature_events(
      organization_id, signature_request_id, signer_id, event_type, metadata
    ) values (
      signer_row.organization_id, signer_row.signature_request_id, signer_row.id,
      'signature_consent.accepted',
      jsonb_build_object('consent_version','pactora-sign-consent-v1','method','typed_name')
    );

    insert into public.signature_events(
      organization_id, signature_request_id, signer_id, event_type, metadata
    ) values (
      signer_row.organization_id, signer_row.signature_request_id, signer_row.id,
      'signature_signer.signed',
      jsonb_build_object('method','typed_name','document_sha256',request_row.document_sha256)
    );

    if not exists (
      select 1 from public.signature_signers remaining
      where remaining.signature_request_id = signer_row.signature_request_id
        and remaining.id <> signer_row.id
        and remaining.status <> 'signed'
    ) then
      next_request_status := 'completed';
    else
      next_request_status := 'partially_signed';
    end if;

    update public.signature_requests
    set status = next_request_status,
        completed_at = case when next_request_status = 'completed' then now_at else null end
    where id = signer_row.signature_request_id;

    if next_request_status = 'completed' then
      insert into public.signature_events(
        organization_id, signature_request_id, event_type, metadata
      ) values (
        signer_row.organization_id, signer_row.signature_request_id,
        'signature_request.completed',
        jsonb_build_object('document_sha256',request_row.document_sha256)
      );
    end if;

    insert into public.audit_logs(
      organization_id, actor_user_id, action, entity_type, entity_id, metadata
    ) values (
      signer_row.organization_id, null, 'signature_signer.signed',
      'signature_signer', signer_row.id,
      jsonb_build_object(
        'signature_request_id',signer_row.signature_request_id,
        'document_sha256',request_row.document_sha256,
        'method','typed_name',
        'consent_version','pactora-sign-consent-v1'
      )
    );

    return jsonb_build_object(
      'result','signed',
      'signer_status','signed',
      'request_status',next_request_status,
      'signed_at',now_at
    );
  end if;

  normalized_name := nullif(btrim(typed_name), '');
  if normalized_name is null or lower(normalized_name) <> lower(signer_row.display_name) then
    raise exception 'The signer name must be confirmed to decline this request' using errcode = '22023';
  end if;

  update public.signature_signers
  set status = 'declined', declined_at = now_at
  where id = signer_row.id;

  update public.signature_requests
  set status = 'declined', completed_at = null
  where id = signer_row.signature_request_id;

  insert into public.signature_events(
    organization_id, signature_request_id, signer_id, event_type, metadata
  ) values (
    signer_row.organization_id, signer_row.signature_request_id, signer_row.id,
    'signature_signer.declined',
    jsonb_build_object('channel','public_invitation')
  );

  insert into public.signature_events(
    organization_id, signature_request_id, event_type, metadata
  ) values (
    signer_row.organization_id, signer_row.signature_request_id,
    'signature_request.declined',
    jsonb_build_object('declined_signer_id',signer_row.id)
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    signer_row.organization_id, null, 'signature_signer.declined',
    'signature_signer', signer_row.id,
    jsonb_build_object('signature_request_id',signer_row.signature_request_id)
  );

  return jsonb_build_object(
    'result','declined',
    'signer_status','declined',
    'request_status','declined',
    'declined_at',now_at
  );
end;
$$;

revoke all on function public.respond_to_signature_invitation(text,text,text,boolean) from public;
grant execute on function public.respond_to_signature_invitation(text,text,text,boolean) to anon, authenticated;
