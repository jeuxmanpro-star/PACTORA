-- Pactora Sign foundation: tenant-scoped signing requests and ordered signers.
-- This migration creates evidence records, not a claim of qualified electronic signature.

-- The (id, organization_id) unique index is already created by
-- 20261214001400_contract_evidence_document_links.sql and is reused by this FK.
-- Only document_versions needs the additional three-column candidate key.
create unique index doc_versions_id_doc_org_sign_fk_uidx
  on public.document_versions(id, document_id, organization_id);

create table public.signature_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  document_id uuid not null,
  document_version_id uuid not null,
  document_sha256 text not null check (document_sha256 ~ '^[a-f0-9]{64}$'),
  status text not null default 'pending'
    check (status in ('pending','partially_signed','completed','cancelled','expired')),
  created_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint signature_requests_document_fk
    foreign key (document_id, organization_id)
    references public.documents(id, organization_id) on delete restrict,
  constraint signature_requests_version_fk
    foreign key (document_version_id, document_id, organization_id)
    references public.document_versions(id, document_id, organization_id) on delete restrict,
  unique (id, organization_id),
  check (expires_at > created_at),
  check ((status = 'completed' and completed_at is not null) or (status <> 'completed' and completed_at is null))
);
create index signature_requests_org_created_idx
  on public.signature_requests(organization_id, created_at desc);

create table public.signature_signers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  signature_request_id uuid not null,
  signer_type text not null check (signer_type in ('internal','external')),
  user_id uuid references auth.users(id) on delete restrict,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 120),
  email text not null check (email = lower(email) and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  signing_order integer not null check (signing_order between 1 and 10),
  status text not null default 'pending'
    check (status in ('pending','viewed','signed','declined','revoked')),
  invitation_token_hash text,
  invitation_expires_at timestamptz,
  signed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint signature_signers_request_fk
    foreign key (signature_request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  unique (signature_request_id, signing_order),
  unique (signature_request_id, email),
  unique (id, signature_request_id, organization_id),
  check (
    (signer_type = 'internal' and user_id is not null and invitation_token_hash is null and invitation_expires_at is null)
    or
    (signer_type = 'external' and user_id is null
      and invitation_token_hash ~ '^[a-f0-9]{64}$'
      and invitation_expires_at is not null)
  ),
  check ((status = 'signed' and signed_at is not null) or (status <> 'signed' and signed_at is null))
);
create index signature_signers_org_status_idx
  on public.signature_signers(organization_id, status, signature_request_id);

create table public.signature_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  signature_request_id uuid not null,
  signer_id uuid,
  event_type text not null check (event_type in (
    'signature_request.created','signature_signer.added'
  )),
  actor_user_id uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (signature_request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, signature_request_id, organization_id)
    references public.signature_signers(id, signature_request_id, organization_id) on delete restrict
);
create index signature_events_request_idx
  on public.signature_events(signature_request_id, created_at, id);

create or replace function public.guard_signature_event_immutable()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Signature event history is append-only' using errcode = '23514';
end;
$$;
revoke all on function public.guard_signature_event_immutable() from public;
create trigger signature_events_immutable
before update or delete on public.signature_events
for each row execute function public.guard_signature_event_immutable();

alter table public.signature_requests enable row level security;
alter table public.signature_signers enable row level security;
alter table public.signature_events enable row level security;

revoke all on public.signature_requests, public.signature_signers, public.signature_events from anon, authenticated;
grant select on public.signature_requests, public.signature_signers, public.signature_events to authenticated;

create policy signature_requests_select_managers on public.signature_requests
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_signers_select_managers on public.signature_signers
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_events_select_managers on public.signature_events
for select to authenticated using (public.can_manage_org(organization_id));

create or replace function public.create_signature_request(
  target_organization_id uuid,
  target_document_id uuid,
  target_document_version_id uuid,
  target_signers jsonb,
  target_expires_at timestamptz
)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_id uuid;
  document_digest text;
  item jsonb;
  signer_type_value text;
  signer_name text;
  signer_email text;
  signer_user_id uuid;
  signer_order integer;
  invitation_digest text;
  signer_expiry timestamptz;
  signer_id uuid;
  signer_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to create signature requests' using errcode = '42501';
  end if;
  if target_signers is null or jsonb_typeof(target_signers) <> 'array'
     or jsonb_array_length(target_signers) < 1 or jsonb_array_length(target_signers) > 10
     or target_expires_at is null
     or target_expires_at <= now() + interval '1 hour'
     or target_expires_at > now() + interval '30 days' then
    raise exception 'Invalid signature request details' using errcode = '22023';
  end if;

  select v.checksum_sha256 into document_digest
  from public.documents d
  join public.document_versions v
    on v.document_id = d.id and v.organization_id = d.organization_id
  where d.id = target_document_id
    and d.organization_id = target_organization_id
    and d.status = 'active'
    and v.id = target_document_version_id
    and v.checksum_sha256 is not null
  for share of d, v;
  if document_digest is null or document_digest !~ '^[a-f0-9]{64}$' then
    raise exception 'An active document version with a SHA-256 checksum is required' using errcode = '23514';
  end if;

  insert into public.signature_requests(
    organization_id, document_id, document_version_id, document_sha256,
    created_by, expires_at
  ) values (
    target_organization_id, target_document_id, target_document_version_id,
    document_digest, actor_id, target_expires_at
  ) returning id into request_id;

  signer_count := 0;
  for item in select value from jsonb_array_elements(target_signers)
  loop
    signer_count := signer_count + 1;
    signer_type_value := item ->> 'signer_type';
    signer_name := nullif(btrim(item ->> 'display_name'), '');
    signer_email := lower(btrim(coalesce(item ->> 'email', '')));
    signer_order := nullif(item ->> 'signing_order', '')::integer;
    invitation_digest := item ->> 'invitation_token_hash';
    signer_user_id := null;
    signer_expiry := null;

    if signer_type_value not in ('internal','external')
       or signer_name is null or char_length(signer_name) not between 2 and 120
       or signer_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
       or signer_order is null or signer_order not between 1 and 10 then
      raise exception 'Invalid signer details' using errcode = '22023';
    end if;

    if signer_type_value = 'internal' then
      begin
        signer_user_id := (item ->> 'user_id')::uuid;
      exception when others then
        raise exception 'Internal signer user_id must be a UUID' using errcode = '22023';
      end;
      if invitation_digest is not null
         or not exists (
           select 1 from public.organization_memberships m
           join auth.users u on u.id = m.user_id
           where m.organization_id = target_organization_id
             and m.user_id = signer_user_id
             and m.status = 'active'
             and lower(u.email) = signer_email
         ) then
        raise exception 'Internal signer must be an active member with a matching email' using errcode = '42501';
      end if;
    else
      if item ? 'user_id'
         or invitation_digest is null
         or invitation_digest !~ '^[a-f0-9]{64}$' then
        raise exception 'External signer requires a SHA-256 invitation token digest only' using errcode = '22023';
      end if;
      signer_expiry := least(target_expires_at, now() + interval '7 days');
    end if;

    insert into public.signature_signers(
      organization_id, signature_request_id, signer_type, user_id,
      display_name, email, signing_order, invitation_token_hash, invitation_expires_at
    ) values (
      target_organization_id, request_id, signer_type_value, signer_user_id,
      signer_name, signer_email, signer_order, invitation_digest, signer_expiry
    ) returning id into signer_id;

    insert into public.signature_events(
      organization_id, signature_request_id, signer_id, event_type, actor_user_id, metadata
    ) values (
      target_organization_id, request_id, signer_id, 'signature_signer.added', actor_id,
      jsonb_build_object('signer_type', signer_type_value, 'signing_order', signer_order)
    );
  end loop;

  insert into public.signature_events(
    organization_id, signature_request_id, event_type, actor_user_id, metadata
  ) values (
    target_organization_id, request_id, 'signature_request.created', actor_id,
    jsonb_build_object(
      'document_id', target_document_id,
      'document_version_id', target_document_version_id,
      'document_sha256', document_digest,
      'signer_count', signer_count,
      'expires_at', target_expires_at
    )
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'signature_request.created', 'signature_request', request_id,
    jsonb_build_object('document_version_id', target_document_version_id, 'signer_count', signer_count)
  );

  return request_id;
end;
$$;
revoke all on function public.create_signature_request(uuid,uuid,uuid,jsonb,timestamptz) from public;
grant execute on function public.create_signature_request(uuid,uuid,uuid,jsonb,timestamptz) to authenticated;
