create table public.signature_api_idempotency (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  idempotency_key_hash text not null
    check (idempotency_key_hash ~ '^[a-f0-9]{64}$'),
  request_fingerprint text not null
    check (request_fingerprint ~ '^[a-f0-9]{64}$'),
  request_id uuid references public.signature_requests(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, idempotency_key_hash)
);

alter table public.signature_api_idempotency enable row level security;
revoke all on table public.signature_api_idempotency from public, anon, authenticated;

comment on table public.signature_api_idempotency is
  'Hashed idempotency keys for the authenticated Signature API. Raw keys and signing tokens are never stored.';

create or replace function public.create_signature_request_idempotent(
  target_organization_id uuid,
  target_document_id uuid,
  target_document_version_id uuid,
  target_document_sha256 text,
  target_title text,
  target_expires_at timestamptz,
  target_signers jsonb,
  target_idempotency_key_hash text,
  target_request_fingerprint text
)
returns table(request_id uuid, replayed boolean)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  reservation_id uuid;
  existing_row public.signature_api_idempotency%rowtype;
  created_request_id uuid;
begin
  if actor_id is null or not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to use the Signature API'
      using errcode = '42501';
  end if;
  if target_idempotency_key_hash is null
    or target_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    or target_request_fingerprint is null
    or target_request_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid idempotency metadata' using errcode = '22023';
  end if;

  select * into existing_row
  from public.signature_api_idempotency i
  where i.organization_id = target_organization_id
    and i.idempotency_key_hash = target_idempotency_key_hash
  for update;

  if found then
    if existing_row.request_fingerprint <> target_request_fingerprint then
      raise exception 'Idempotency key was reused with a different request payload'
        using errcode = '23505';
    end if;
    if existing_row.request_id is null then
      raise exception 'Idempotent request is still being processed'
        using errcode = '55P03';
    end if;
    return query select existing_row.request_id, true;
    return;
  end if;

  insert into public.signature_api_idempotency(
    organization_id, idempotency_key_hash, request_fingerprint, created_by
  ) values (
    target_organization_id, target_idempotency_key_hash, target_request_fingerprint, actor_id
  )
  on conflict (organization_id, idempotency_key_hash) do nothing
  returning id into reservation_id;

  if reservation_id is null then
    select * into existing_row
    from public.signature_api_idempotency i
    where i.organization_id = target_organization_id
      and i.idempotency_key_hash = target_idempotency_key_hash
    for update;
    if not found then
      raise exception 'Could not reserve the idempotency key' using errcode = '55P03';
    end if;
    if existing_row.request_fingerprint <> target_request_fingerprint then
      raise exception 'Idempotency key was reused with a different request payload'
        using errcode = '23505';
    end if;
    if existing_row.request_id is null then
      raise exception 'Idempotent request is still being processed'
        using errcode = '55P03';
    end if;
    return query select existing_row.request_id, true;
    return;
  end if;

  created_request_id := public.create_signature_request(
    target_organization_id,
    target_document_id,
    target_document_version_id,
    target_document_sha256,
    target_title,
    target_expires_at,
    target_signers
  );

  update public.signature_api_idempotency
  set request_id = created_request_id
  where id = reservation_id;

  return query select created_request_id, false;
end;
$$;

revoke all on function public.create_signature_request_idempotent(
  uuid,uuid,uuid,text,text,timestamptz,jsonb,text,text
) from public;
grant execute on function public.create_signature_request_idempotent(
  uuid,uuid,uuid,text,text,timestamptz,jsonb,text,text
) to authenticated;
