-- Electronic signature request foundation.
-- Add the composite key needed to prove a request is pinned to a version in its tenant.
create unique index document_versions_document_version_org_uidx
  on public.document_versions(document_id, id, organization_id);

-- Requests are pinned to one immutable document version and use one-time, hashed bearer tokens.
-- This records consent workflow metadata; legal qualification depends on jurisdiction and evidence controls.

create table public.signature_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  document_id uuid not null,
  document_version_id uuid not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  signer_name text not null,
  signer_email text not null,
  signing_token_hash text not null unique,
  status text not null default 'pending',
  expires_at timestamptz not null,
  signed_at timestamptz,
  signature_sha256 text,
  declined_at timestamptz,
  created_at timestamptz not null default now(),
  constraint signature_requests_document_version_fk
    foreign key (document_id, document_version_id, organization_id)
    references public.document_versions(document_id, id, organization_id) on delete restrict,
  constraint signature_requests_signer_name check (char_length(btrim(signer_name)) between 2 and 160),
  constraint signature_requests_signer_email check (
    char_length(signer_email) between 5 and 254 and signer_email = lower(btrim(signer_email))
    and signer_email ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'
  ),
  constraint signature_requests_token_hash check (signing_token_hash ~ '^[a-f0-9]{64}$'),
  constraint signature_requests_status check (status in ('pending','signed','declined','cancelled','expired')),
  constraint signature_requests_expiry check (expires_at > created_at and expires_at <= created_at + interval '90 days'),
  constraint signature_requests_signature_digest check (signature_sha256 is null or signature_sha256 ~ '^[a-f0-9]{64}$'),
  constraint signature_requests_terminal_state check (
    (status = 'pending' and signed_at is null and signature_sha256 is null and declined_at is null)
    or (status = 'signed' and signed_at is not null and signature_sha256 is not null and declined_at is null)
    or (status = 'declined' and signed_at is null and signature_sha256 is null and declined_at is not null)
    or (status in ('cancelled','expired') and signed_at is null and signature_sha256 is null and declined_at is null)
  ),
  unique (id, organization_id)
);

create index signature_requests_org_created_idx
  on public.signature_requests(organization_id, created_at desc);
create index signature_requests_pending_expiry_idx
  on public.signature_requests(expires_at)
  where status = 'pending';

create table public.signature_events (
  id uuid primary key default gen_random_uuid(),
  signature_request_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  event_type text not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  constraint signature_events_request_fk
    foreign key (signature_request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  constraint signature_events_type check (
    event_type in ('request.created','request.signed','request.declined','request.cancelled','request.expired')
  )
);

create index signature_events_request_idx
  on public.signature_events(signature_request_id, occurred_at, id);

alter table public.signature_requests enable row level security;
alter table public.signature_events enable row level security;

grant select on public.signature_requests, public.signature_events to authenticated;
create policy "signature_requests_select_org_members"
on public.signature_requests for select to authenticated
using (public.is_org_member(organization_id));
create policy "signature_events_select_org_members"
on public.signature_events for select to authenticated
using (public.is_org_member(organization_id));

create or replace function public.reject_signature_event_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Signature events are append-only' using errcode = '23514';
end;
$$;
revoke all on function public.reject_signature_event_mutation() from public;

create trigger signature_events_immutable
before update or delete on public.signature_events
for each row execute function public.reject_signature_event_mutation();

create or replace function public.create_signature_request(
  target_organization_id uuid,
  target_document_id uuid,
  target_document_version_id uuid,
  target_signer_name text,
  target_signer_email text,
  target_expires_at timestamptz
)
returns table(request_id uuid, signing_token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  raw_token text;
  new_request_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to request a signature' using errcode = '42501';
  end if;
  if target_expires_at <= now() or target_expires_at > now() + interval '90 days' then
    raise exception 'Signature request expiry must be within 90 days' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.documents d
    join public.document_versions v on v.document_id = d.id and v.organization_id = d.organization_id
    where d.id = target_document_id and d.organization_id = target_organization_id
      and d.status = 'active' and v.id = target_document_version_id
  ) then
    raise exception 'An active document version in this organization is required' using errcode = '23503';
  end if;

  raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.signature_requests (
    organization_id, document_id, document_version_id, created_by,
    signer_name, signer_email, signing_token_hash, expires_at
  ) values (
    target_organization_id, target_document_id, target_document_version_id, auth.uid(),
    btrim(target_signer_name), lower(btrim(target_signer_email)),
    encode(extensions.digest(raw_token, 'sha256'), 'hex'), target_expires_at
  ) returning id into new_request_id;

  insert into public.signature_events(signature_request_id, organization_id, event_type, actor_user_id, details)
  values (new_request_id, target_organization_id, 'request.created', auth.uid(),
    jsonb_build_object('document_id', target_document_id, 'document_version_id', target_document_version_id));

  return query select new_request_id, raw_token, target_expires_at;
end;
$$;

revoke all on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz) from public;
grant execute on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz) to authenticated;

create or replace function public.complete_signature_request(
  target_signing_token text,
  target_signature_sha256 text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  matched_request public.signature_requests%rowtype;
begin
  if target_signing_token is null or char_length(target_signing_token) <> 64
     or target_signing_token !~ '^[a-f0-9]{64}$'
     or target_signature_sha256 is null or target_signature_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid signing credentials or signature digest' using errcode = '22023';
  end if;

  update public.signature_requests
  set status = 'signed',
      signed_at = now(),
      signature_sha256 = target_signature_sha256
  where signing_token_hash = encode(extensions.digest(target_signing_token, 'sha256'), 'hex')
    and status = 'pending'
    and expires_at > now()
  returning * into matched_request;

  if not found then
    raise exception 'Signature request is unavailable, expired or already completed' using errcode = 'P0002';
  end if;

  insert into public.signature_events(signature_request_id, organization_id, event_type, details)
  values (matched_request.id, matched_request.organization_id, 'request.signed',
    jsonb_build_object('signature_sha256', target_signature_sha256));

  return matched_request.id;
end;
$$;

revoke all on function public.complete_signature_request(text,text) from public;
grant execute on function public.complete_signature_request(text,text) to anon, authenticated;
