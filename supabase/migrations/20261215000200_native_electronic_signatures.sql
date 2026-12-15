-- Native electronic-signature foundation. This records evidence-backed e-signatures,
-- not qualified signatures or a universal guarantee of legal enforceability.

create table public.signature_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  document_id uuid not null,
  document_version_id uuid not null,
  document_sha256 text not null check (document_sha256 ~ '^[a-f0-9]{64}$'),
  title text not null check (char_length(btrim(title)) between 2 and 180),
  status text not null default 'open' check (status in ('open','completed','cancelled','expired')),
  consent_text_version text not null default 'pactora-sign-consent-v1'
    check (char_length(consent_text_version) between 1 and 80),
  created_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (document_id, organization_id)
    references public.documents(id, organization_id) on delete restrict,
  foreign key (document_version_id, organization_id)
    references public.document_versions(id, organization_id) on delete restrict,
  check (expires_at > created_at),
  check ((status = 'completed' and completed_at is not null) or (status <> 'completed' and completed_at is null))
);
create index signature_requests_org_created_idx
  on public.signature_requests(organization_id, created_at desc);
create index signature_requests_document_idx
  on public.signature_requests(document_id, created_at desc);

create table public.signature_signers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  request_id uuid not null,
  signer_order integer not null check (signer_order between 1 and 10),
  signer_kind text not null check (signer_kind in ('internal','external')),
  signer_user_id uuid references auth.users(id) on delete restrict,
  signer_name text not null check (char_length(btrim(signer_name)) between 2 and 160),
  signer_email text not null check (
    char_length(signer_email) between 3 and 254
    and signer_email = lower(btrim(signer_email))
    and signer_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  ),
  access_token_hash text,
  status text not null default 'pending'
    check (status in ('pending','viewed','signed','declined','revoked','expired')),
  invited_at timestamptz not null default now(),
  viewed_at timestamptz,
  signed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, request_id, organization_id),
  unique (request_id, signer_order),
  unique (request_id, signer_email),
  foreign key (request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  check (
    (signer_kind = 'internal' and signer_user_id is not null and access_token_hash is null)
    or (
      signer_kind = 'external' and signer_user_id is null
      and access_token_hash is not null and access_token_hash ~ '^[a-f0-9]{64}$'
    )
  ),
  check ((status = 'signed' and signed_at is not null) or (status <> 'signed' and signed_at is null)),
  check (viewed_at is null or viewed_at >= invited_at)
);
create index signature_signers_request_order_idx
  on public.signature_signers(request_id, signer_order);
create index signature_signers_user_idx
  on public.signature_signers(organization_id, signer_user_id) where signer_user_id is not null;

create or replace function public.is_valid_signature_payload(payload jsonb)
returns boolean language plpgsql immutable
set search_path = pg_catalog, public
as $$
declare
  stroke jsonb;
  point jsonb;
begin
  if payload is null or jsonb_typeof(payload) is distinct from 'object'
    or octet_length(payload::text) > 50000 then return false; end if;
  if payload ->> 'mode' = 'typed' then
    if jsonb_typeof(payload -> 'text') is distinct from 'string' then return false; end if;
    return char_length(btrim(payload ->> 'text')) between 2 and 120;
  end if;
  if payload ->> 'mode' is distinct from 'drawn' then return false; end if;
  if jsonb_typeof(payload -> 'strokes') is distinct from 'array' then return false; end if;
  if jsonb_array_length(payload -> 'strokes') not between 1 and 12 then return false; end if;
  for stroke in select value from jsonb_array_elements(payload -> 'strokes') loop
    if jsonb_typeof(stroke) is distinct from 'array' then return false; end if;
    if jsonb_array_length(stroke) not between 2 and 150 then return false; end if;
    for point in select value from jsonb_array_elements(stroke) loop
      if jsonb_typeof(point) is distinct from 'object' then return false; end if;
      if jsonb_typeof(point -> 'x') is distinct from 'number'
        or jsonb_typeof(point -> 'y') is distinct from 'number' then return false; end if;
      if (point ->> 'x')::numeric not between 0 and 1
        or (point ->> 'y')::numeric not between 0 and 1 then return false; end if;
    end loop;
  end loop;
  return true;
end;
$$;
revoke all on function public.is_valid_signature_payload(jsonb) from public;
grant execute on function public.is_valid_signature_payload(jsonb) to authenticated, service_role;
create table public.electronic_signatures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  request_id uuid not null,
  signer_id uuid not null,
  signer_name_snapshot text not null check (char_length(btrim(signer_name_snapshot)) between 2 and 160),
  signer_email_snapshot text not null,
  authentication_method text not null check (authentication_method in ('authenticated_account','single_use_link')),
  consent_text_version text not null,
  consented_at timestamptz not null,
  signed_at timestamptz not null default now(),
  document_sha256 text not null check (document_sha256 ~ '^[a-f0-9]{64}$'),
  signature_payload jsonb not null check (public.is_valid_signature_payload(signature_payload)),
  signature_payload_sha256 text generated always as
    (encode(digest(signature_payload::text, 'sha256'), 'hex')) stored,
  created_at timestamptz not null default now(),
  unique (signer_id),
  unique (id, organization_id),
  foreign key (request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, request_id, organization_id)
    references public.signature_signers(id, request_id, organization_id) on delete restrict
);
create index electronic_signatures_request_idx
  on public.electronic_signatures(request_id, signed_at);

create table public.signature_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  request_id uuid not null,
  signer_id uuid,
  event_type text not null check (event_type in (
    'signature.request_created','signature.signer_invited','signature.signer_viewed',
    'signature.signed','signature.declined','signature.revoked',
    'signature.expired','signature.request_completed','signature.request_cancelled'
  )),
  actor_user_id uuid references auth.users(id) on delete set null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, request_id, organization_id)
    references public.signature_signers(id, request_id, organization_id) on delete restrict
);
create index signature_events_request_idx on public.signature_events(request_id, created_at desc);

-- A request can only point to a version of its own source document.
create or replace function public.guard_signature_request_source()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare version_document_id uuid;
begin
  select v.document_id into version_document_id
  from public.document_versions v
  where v.id = new.document_version_id and v.organization_id = new.organization_id;
  if not found or version_document_id <> new.document_id then
    raise exception 'Signing version must belong to the selected document and organization' using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' and (
    new.organization_id is distinct from old.organization_id
    or new.document_id is distinct from old.document_id
    or new.document_version_id is distinct from old.document_version_id
    or new.document_sha256 is distinct from old.document_sha256
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
    or new.expires_at is distinct from old.expires_at
    or new.title is distinct from old.title
  ) then
    raise exception 'Signing subject and request details are immutable' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and (old.status <> 'open' or new.status not in ('completed','cancelled','expired')) then
    raise exception 'Invalid signature request transition' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.guard_signature_request_source() from public;
create trigger signature_requests_source_guard
before insert or update on public.signature_requests
for each row execute function public.guard_signature_request_source();

create or replace function public.guard_signature_signer_transition()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Signature signer history cannot be deleted' using errcode = '23514';
  end if;
  if new.id is distinct from old.id
    or new.organization_id is distinct from old.organization_id
    or new.request_id is distinct from old.request_id
    or new.signer_order is distinct from old.signer_order
    or new.signer_kind is distinct from old.signer_kind
    or new.signer_user_id is distinct from old.signer_user_id
    or new.signer_name is distinct from old.signer_name
    or new.signer_email is distinct from old.signer_email
    or new.invited_at is distinct from old.invited_at
    or new.created_at is distinct from old.created_at
    or old.status not in ('pending','viewed')
    or new.status not in ('viewed','signed','declined','revoked','expired') then
    raise exception 'Invalid signature signer transition' using errcode = '23514';
  end if;
  if old.status = 'viewed' and new.status = 'viewed' and new.viewed_at is distinct from old.viewed_at then
    raise exception 'Signer view timestamp is immutable once recorded' using errcode = '23514';
  end if;
  if new.status = 'signed' and new.signed_at is null then
    raise exception 'Signed status requires a signing timestamp' using errcode = '23514';
  end if;
  if new.status <> 'signed' and new.signed_at is not null then
    raise exception 'Only signed participants may have a signing timestamp' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_signature_signer_transition() from public;
create trigger signature_signers_transition_guard
before update or delete on public.signature_signers
for each row execute function public.guard_signature_signer_transition();

create or replace function public.guard_electronic_signature_immutable()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Electronic signature evidence is append-only' using errcode = '23514';
end;
$$;
revoke all on function public.guard_electronic_signature_immutable() from public;
create trigger electronic_signatures_immutable
before update or delete on public.electronic_signatures
for each row execute function public.guard_electronic_signature_immutable();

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
alter table public.electronic_signatures enable row level security;
alter table public.signature_events enable row level security;
revoke all on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events from anon, authenticated;
grant select on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events to authenticated;
grant all on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events to service_role;
create policy signature_requests_select_managers on public.signature_requests
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_signers_select_managers on public.signature_signers
for select to authenticated using (public.can_manage_org(organization_id));
create policy electronic_signatures_select_managers on public.electronic_signatures
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_events_select_managers on public.signature_events
for select to authenticated using (public.can_manage_org(organization_id));

create or replace function public.create_signature_request(
  target_organization_id uuid,
  target_document_id uuid,
  target_document_version_id uuid,
  target_document_sha256 text,
  target_title text,
  target_expires_at timestamptz,
  target_signers jsonb
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_id uuid;
  version_row public.document_versions%rowtype;
  signer jsonb;
  signer_kind_value text;
  signer_email text;
  signer_name text;
  signer_user_id uuid;
  token_hash text;
  signer_id uuid;
  signer_index integer := 0;
  signer_count integer;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to request signatures' using errcode = '42501';
  end if;
  if target_document_sha256 is null or target_document_sha256 !~ '^[a-f0-9]{64}$'
    or target_title is null or char_length(btrim(target_title)) not between 2 and 180
    or target_expires_at <= now() + interval '1 hour'
    or target_expires_at > now() + interval '30 days'
    or jsonb_typeof(target_signers) is distinct from 'array' then
    raise exception 'Invalid signature request details' using errcode = '22023';
  end if;
  signer_count := jsonb_array_length(target_signers);
  if signer_count < 1 or signer_count > 10 then
    raise exception 'A signature request must have between 1 and 10 signers' using errcode = '22023';
  end if;
  perform 1 from public.documents d
  where d.id = target_document_id and d.organization_id = target_organization_id
    and d.status = 'active' and d.archived_at is null
  for share;
  if not found then raise exception 'Active source document not found' using errcode = 'P0002'; end if;
  select * into version_row from public.document_versions v
  where v.id = target_document_version_id and v.document_id = target_document_id
    and v.organization_id = target_organization_id
  for share;
  if not found then raise exception 'Source document version not found' using errcode = 'P0002'; end if;
  if version_row.checksum_sha256 is not null and version_row.checksum_sha256 <> target_document_sha256 then
    raise exception 'Document digest does not match the registered version checksum' using errcode = '23514';
  end if;
  insert into public.signature_requests(
    organization_id, document_id, document_version_id, document_sha256, title,
    created_by, expires_at
  ) values (
    target_organization_id, target_document_id, target_document_version_id,
    target_document_sha256, btrim(target_title), actor_id, target_expires_at
  ) returning id into request_id;
  for signer in select value from jsonb_array_elements(target_signers) loop
    signer_index := signer_index + 1;
    signer_kind_value := signer ->> 'kind';
    signer_name := nullif(btrim(signer ->> 'name'), '');
    signer_email := lower(nullif(btrim(signer ->> 'email'), ''));
    if signer_kind_value not in ('internal','external') or signer_name is null
      or char_length(signer_name) not between 2 and 160
      or signer_email is null or char_length(signer_email) not between 3 and 254
      or signer_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
      raise exception 'Invalid signer identity' using errcode = '22023';
    end if;
    if signer_kind_value = 'internal' then
      if coalesce(signer ->> 'user_id','') !~* '^[0-9a-f-]{36}$' or signer ? 'token_hash' then
        raise exception 'Internal signer must use an authenticated account and no access token' using errcode = '22023';
      end if;
      signer_user_id := (signer ->> 'user_id')::uuid;
      if not exists (
        select 1 from public.organization_memberships m
        join auth.users u on u.id = m.user_id
        where m.organization_id = target_organization_id and m.user_id = signer_user_id
          and m.status = 'active' and lower(u.email) = signer_email
      ) then raise exception 'Internal signer must be an active member with the matching email' using errcode = '42501'; end if;
      token_hash := null;
    else
      if signer ? 'user_id' then raise exception 'External signer cannot be bound to an account' using errcode = '22023'; end if;
      token_hash := signer ->> 'token_hash';
      if token_hash is null or token_hash !~ '^[a-f0-9]{64}$' then
        raise exception 'External signer requires a SHA-256 access-token digest' using errcode = '22023';
      end if;
      signer_user_id := null;
    end if;
    if exists (select 1 from public.signature_signers s where s.request_id = request_id and s.signer_email = signer_email) then
      raise exception 'Signer email addresses must be unique within a request' using errcode = '23505';
    end if;
    insert into public.signature_signers(
      organization_id, request_id, signer_order, signer_kind, signer_user_id,
      signer_name, signer_email, access_token_hash
    ) values (
      target_organization_id, request_id, signer_index, signer_kind_value, signer_user_id,
      signer_name, signer_email, token_hash
    ) returning id into signer_id;
    insert into public.signature_events(organization_id, request_id, signer_id, event_type, actor_user_id, details)
    values (target_organization_id, request_id, signer_id, 'signature.signer_invited', actor_id,
      jsonb_build_object('signer_order', signer_index, 'signer_kind', signer_kind_value));
  end loop;
  insert into public.signature_events(organization_id, request_id, event_type, actor_user_id, details)
  values (target_organization_id, request_id, 'signature.request_created', actor_id,
    jsonb_build_object('document_id', target_document_id, 'document_version_id', target_document_version_id,
      'document_sha256', target_document_sha256, 'signer_count', signer_count, 'expires_at', target_expires_at));
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, actor_id, 'signature.request_created', 'signature_request', request_id,
    jsonb_build_object('document_id', target_document_id, 'signer_count', signer_count));
  return request_id;
end;
$$;
revoke all on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz,jsonb) from public;
grant execute on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz,jsonb) to authenticated;

create or replace function public.record_electronic_signature(
  target_signer_id uuid,
  target_external_token_hash text,
  target_signer_name text,
  target_signer_email text,
  target_consent boolean,
  target_consent_text_version text,
  target_signature_payload jsonb
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  signature_id uuid;
  actor_id uuid := auth.uid();
  method_value text;
begin
  select * into signer_row from public.signature_signers s where s.id = target_signer_id for update;
  if not found then raise exception 'Signature invitation not found' using errcode = 'P0002'; end if;
  select * into request_row from public.signature_requests r
  where r.id = signer_row.request_id and r.organization_id = signer_row.organization_id for update;
  if not found or request_row.status <> 'open' or request_row.expires_at <= now() then
    raise exception 'Signature request is no longer open' using errcode = '23514';
  end if;
  if signer_row.status not in ('pending','viewed') then
    raise exception 'This signer invitation has already been consumed' using errcode = '23514';
  end if;
  if signer_row.signer_kind = 'internal' then
    if actor_id is null or signer_row.signer_user_id <> actor_id
      or not exists (select 1 from public.organization_memberships m
        where m.organization_id = signer_row.organization_id and m.user_id = actor_id and m.status = 'active') then
      raise exception 'The authenticated signer is not authorized for this invitation' using errcode = '42501';
    end if;
    method_value := 'authenticated_account';
  else
    if target_external_token_hash is null or target_external_token_hash !~ '^[a-f0-9]{64}$'
      or signer_row.access_token_hash is distinct from target_external_token_hash then
      raise exception 'Invalid or already-used signing link' using errcode = '42501';
    end if;
    method_value := 'single_use_link';
  end if;
  if target_consent is distinct from true or target_consent_text_version is null
    or char_length(target_consent_text_version) not between 1 and 80
    or target_consent_text_version <> request_row.consent_text_version
    or not public.is_valid_signature_payload(target_signature_payload)
    or target_signer_name is null or char_length(btrim(target_signer_name)) not between 2 and 160
    or lower(btrim(coalesce(target_signer_email,''))) <> signer_row.signer_email
    or jsonb_typeof(target_signature_payload) <> 'object'
    or octet_length(target_signature_payload::text) > 50000 then
    raise exception 'Consent, signer identity or signature payload is invalid' using errcode = '22023';
  end if;
  if (target_signature_payload ->> 'mode' = 'typed' and
      (jsonb_typeof(target_signature_payload -> 'text') is distinct from 'string' or
       char_length(btrim(target_signature_payload ->> 'text')) not between 2 and 120))
    or (target_signature_payload ->> 'mode' = 'drawn' and
      (jsonb_typeof(target_signature_payload -> 'strokes') is distinct from 'array' or
       jsonb_array_length(target_signature_payload -> 'strokes') not between 1 and 12))
    or target_signature_payload ->> 'mode' not in ('typed','drawn') then
    raise exception 'Unsupported signature representation' using errcode = '22023';
  end if;
  if exists (select 1 from public.signature_signers previous
    where previous.request_id = signer_row.request_id
      and previous.signer_order < signer_row.signer_order and previous.status <> 'signed') then
    raise exception 'Previous signers must complete before this signer' using errcode = '55000';
  end if;
  insert into public.electronic_signatures(
    organization_id, request_id, signer_id, signer_name_snapshot, signer_email_snapshot,
    authentication_method, consent_text_version, consented_at, document_sha256, signature_payload
  ) values (
    signer_row.organization_id, signer_row.request_id, signer_row.id, btrim(target_signer_name),
    signer_row.signer_email, method_value, target_consent_text_version, now(),
    request_row.document_sha256, target_signature_payload
  ) returning id into signature_id;
  update public.signature_signers
  set status = 'signed', signed_at = now(), access_token_hash = null
  where id = signer_row.id;
  insert into public.signature_events(organization_id, request_id, signer_id, event_type, actor_user_id, details)
  values (signer_row.organization_id, signer_row.request_id, signer_row.id, 'signature.signed', actor_id,
    jsonb_build_object('signature_id', signature_id, 'authentication_method', method_value,
      'document_sha256', request_row.document_sha256));
  if not exists (select 1 from public.signature_signers s
    where s.request_id = signer_row.request_id and s.status <> 'signed') then
    update public.signature_requests set status = 'completed', completed_at = now()
    where id = request_row.id;
    insert into public.signature_events(organization_id, request_id, event_type, actor_user_id, details)
    values (signer_row.organization_id, signer_row.request_id, 'signature.request_completed', actor_id,
      jsonb_build_object('signature_count', (select count(*) from public.electronic_signatures e where e.request_id = request_row.id)));
  end if;
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (signer_row.organization_id, actor_id, 'signature.signed', 'electronic_signature', signature_id,
    jsonb_build_object('request_id', signer_row.request_id, 'signer_id', signer_row.id,
      'authentication_method', method_value, 'document_sha256', request_row.document_sha256));
  return signature_id;
end;
$$;
revoke all on function public.record_electronic_signature(uuid,text,text,text,boolean,text,jsonb) from public;
grant execute on function public.record_electronic_signature(uuid,text,text,text,boolean,text,jsonb) to authenticated, service_role;)
  ),
  check ((status = 'signed' and signed_at is not null) or (status <> 'signed' and signed_at is null)),
  check (viewed_at is null or viewed_at >= invited_at)
);
create index signature_signers_request_order_idx
  on public.signature_signers(request_id, signer_order);
create index signature_signers_user_idx
  on public.signature_signers(organization_id, signer_user_id) where signer_user_id is not null;

create table public.electronic_signatures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  request_id uuid not null,
  signer_id uuid not null,
  signer_name_snapshot text not null check (char_length(btrim(signer_name_snapshot)) between 2 and 160),
  signer_email_snapshot text not null,
  authentication_method text not null check (authentication_method in ('authenticated_account','single_use_link')),
  consent_text_version text not null,
  consented_at timestamptz not null,
  signed_at timestamptz not null default now(),
  document_sha256 text not null check (document_sha256 ~ '^[a-f0-9]{64}$'),
  signature_payload jsonb not null check (
    jsonb_typeof(signature_payload) = 'object'
    and octet_length(signature_payload::text) <= 50000
    and (
      (signature_payload ->> 'mode' = 'typed'
        and jsonb_typeof(signature_payload -> 'text') = 'string'
        and char_length(btrim(signature_payload ->> 'text')) between 2 and 120)
      or
      (signature_payload ->> 'mode' = 'drawn'
        and jsonb_typeof(signature_payload -> 'strokes') = 'array'
        and jsonb_array_length(signature_payload -> 'strokes') between 1 and 12)
    )
  ),
  signature_payload_sha256 text generated always as
    (encode(digest(signature_payload::text, 'sha256'), 'hex')) stored,
  created_at timestamptz not null default now(),
  unique (signer_id),
  unique (id, organization_id),
  foreign key (request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, request_id, organization_id)
    references public.signature_signers(id, request_id, organization_id) on delete restrict
);
create index electronic_signatures_request_idx
  on public.electronic_signatures(request_id, signed_at);

create table public.signature_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  request_id uuid not null,
  signer_id uuid,
  event_type text not null check (event_type in (
    'signature.request_created','signature.signer_invited','signature.signer_viewed',
    'signature.signed','signature.declined','signature.revoked',
    'signature.expired','signature.request_completed','signature.request_cancelled'
  )),
  actor_user_id uuid references auth.users(id) on delete set null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, request_id, organization_id)
    references public.signature_signers(id, request_id, organization_id) on delete restrict
);
create index signature_events_request_idx on public.signature_events(request_id, created_at desc);

-- A request can only point to a version of its own source document.
create or replace function public.guard_signature_request_source()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare version_document_id uuid;
begin
  select v.document_id into version_document_id
  from public.document_versions v
  where v.id = new.document_version_id and v.organization_id = new.organization_id;
  if not found or version_document_id <> new.document_id then
    raise exception 'Signing version must belong to the selected document and organization' using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' and (
    new.organization_id is distinct from old.organization_id
    or new.document_id is distinct from old.document_id
    or new.document_version_id is distinct from old.document_version_id
    or new.document_sha256 is distinct from old.document_sha256
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
    or new.expires_at is distinct from old.expires_at
    or new.title is distinct from old.title
  ) then
    raise exception 'Signing subject and request details are immutable' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and (old.status <> 'open' or new.status not in ('completed','cancelled','expired')) then
    raise exception 'Invalid signature request transition' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.guard_signature_request_source() from public;
create trigger signature_requests_source_guard
before insert or update on public.signature_requests
for each row execute function public.guard_signature_request_source();

create or replace function public.guard_signature_signer_transition()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Signature signer history cannot be deleted' using errcode = '23514';
  end if;
  if new.id is distinct from old.id
    or new.organization_id is distinct from old.organization_id
    or new.request_id is distinct from old.request_id
    or new.signer_order is distinct from old.signer_order
    or new.signer_kind is distinct from old.signer_kind
    or new.signer_user_id is distinct from old.signer_user_id
    or new.signer_name is distinct from old.signer_name
    or new.signer_email is distinct from old.signer_email
    or new.invited_at is distinct from old.invited_at
    or new.created_at is distinct from old.created_at
    or old.status not in ('pending','viewed')
    or new.status not in ('viewed','signed','declined','revoked','expired') then
    raise exception 'Invalid signature signer transition' using errcode = '23514';
  end if;
  if old.status = 'viewed' and new.status = 'viewed' and new.viewed_at is distinct from old.viewed_at then
    raise exception 'Signer view timestamp is immutable once recorded' using errcode = '23514';
  end if;
  if new.status = 'signed' and new.signed_at is null then
    raise exception 'Signed status requires a signing timestamp' using errcode = '23514';
  end if;
  if new.status <> 'signed' and new.signed_at is not null then
    raise exception 'Only signed participants may have a signing timestamp' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_signature_signer_transition() from public;
create trigger signature_signers_transition_guard
before update or delete on public.signature_signers
for each row execute function public.guard_signature_signer_transition();

create or replace function public.guard_electronic_signature_immutable()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Electronic signature evidence is append-only' using errcode = '23514';
end;
$$;
revoke all on function public.guard_electronic_signature_immutable() from public;
create trigger electronic_signatures_immutable
before update or delete on public.electronic_signatures
for each row execute function public.guard_electronic_signature_immutable();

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
alter table public.electronic_signatures enable row level security;
alter table public.signature_events enable row level security;
revoke all on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events from anon, authenticated;
grant select on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events to authenticated;
grant all on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events to service_role;
create policy signature_requests_select_managers on public.signature_requests
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_signers_select_managers on public.signature_signers
for select to authenticated using (public.can_manage_org(organization_id));
create policy electronic_signatures_select_managers on public.electronic_signatures
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_events_select_managers on public.signature_events
for select to authenticated using (public.can_manage_org(organization_id));

create or replace function public.create_signature_request(
  target_organization_id uuid,
  target_document_id uuid,
  target_document_version_id uuid,
  target_document_sha256 text,
  target_title text,
  target_expires_at timestamptz,
  target_signers jsonb
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_id uuid;
  version_row public.document_versions%rowtype;
  signer jsonb;
  signer_kind_value text;
  signer_email text;
  signer_name text;
  signer_user_id uuid;
  token_hash text;
  signer_id uuid;
  signer_index integer := 0;
  signer_count integer;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to request signatures' using errcode = '42501';
  end if;
  if target_document_sha256 is null or target_document_sha256 !~ '^[a-f0-9]{64}$'
    or target_title is null or char_length(btrim(target_title)) not between 2 and 180
    or target_expires_at <= now() + interval '1 hour'
    or target_expires_at > now() + interval '30 days'
    or jsonb_typeof(target_signers) <> 'array' then
    raise exception 'Invalid signature request details' using errcode = '22023';
  end if;
  signer_count := jsonb_array_length(target_signers);
  if signer_count < 1 or signer_count > 10 then
    raise exception 'A signature request must have between 1 and 10 signers' using errcode = '22023';
  end if;
  perform 1 from public.documents d
  where d.id = target_document_id and d.organization_id = target_organization_id
    and d.status = 'active' and d.archived_at is null
  for share;
  if not found then raise exception 'Active source document not found' using errcode = 'P0002'; end if;
  select * into version_row from public.document_versions v
  where v.id = target_document_version_id and v.document_id = target_document_id
    and v.organization_id = target_organization_id
  for share;
  if not found then raise exception 'Source document version not found' using errcode = 'P0002'; end if;
  if version_row.checksum_sha256 is not null and version_row.checksum_sha256 <> target_document_sha256 then
    raise exception 'Document digest does not match the registered version checksum' using errcode = '23514';
  end if;
  insert into public.signature_requests(
    organization_id, document_id, document_version_id, document_sha256, title,
    created_by, expires_at
  ) values (
    target_organization_id, target_document_id, target_document_version_id,
    target_document_sha256, btrim(target_title), actor_id, target_expires_at
  ) returning id into request_id;
  for signer in select value from jsonb_array_elements(target_signers) loop
    signer_index := signer_index + 1;
    signer_kind_value := signer ->> 'kind';
    signer_name := nullif(btrim(signer ->> 'name'), '');
    signer_email := lower(nullif(btrim(signer ->> 'email'), ''));
    if signer_kind_value not in ('internal','external') or signer_name is null
      or char_length(signer_name) not between 2 and 160
      or signer_email is null or char_length(signer_email) not between 3 and 254
      or signer_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
      raise exception 'Invalid signer identity' using errcode = '22023';
    end if;
    if signer_kind_value = 'internal' then
      if coalesce(signer ->> 'user_id','') !~* '^[0-9a-f-]{36}$' or signer ? 'token_hash' then
        raise exception 'Internal signer must use an authenticated account and no access token' using errcode = '22023';
      end if;
      signer_user_id := (signer ->> 'user_id')::uuid;
      if not exists (
        select 1 from public.organization_memberships m
        join auth.users u on u.id = m.user_id
        where m.organization_id = target_organization_id and m.user_id = signer_user_id
          and m.status = 'active' and lower(u.email) = signer_email
      ) then raise exception 'Internal signer must be an active member with the matching email' using errcode = '42501'; end if;
      token_hash := null;
    else
      if signer ? 'user_id' then raise exception 'External signer cannot be bound to an account' using errcode = '22023'; end if;
      token_hash := signer ->> 'token_hash';
      if token_hash is null or token_hash !~ '^[a-f0-9]{64}$' then
        raise exception 'External signer requires a SHA-256 access-token digest' using errcode = '22023';
      end if;
      signer_user_id := null;
    end if;
    if exists (select 1 from public.signature_signers s where s.request_id = request_id and s.signer_email = signer_email) then
      raise exception 'Signer email addresses must be unique within a request' using errcode = '23505';
    end if;
    insert into public.signature_signers(
      organization_id, request_id, signer_order, signer_kind, signer_user_id,
      signer_name, signer_email, access_token_hash
    ) values (
      target_organization_id, request_id, signer_index, signer_kind_value, signer_user_id,
      signer_name, signer_email, token_hash
    ) returning id into signer_id;
    insert into public.signature_events(organization_id, request_id, signer_id, event_type, actor_user_id, details)
    values (target_organization_id, request_id, signer_id, 'signature.signer_invited', actor_id,
      jsonb_build_object('signer_order', signer_index, 'signer_kind', signer_kind_value));
  end loop;
  insert into public.signature_events(organization_id, request_id, event_type, actor_user_id, details)
  values (target_organization_id, request_id, 'signature.request_created', actor_id,
    jsonb_build_object('document_id', target_document_id, 'document_version_id', target_document_version_id,
      'document_sha256', target_document_sha256, 'signer_count', signer_count, 'expires_at', target_expires_at));
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, actor_id, 'signature.request_created', 'signature_request', request_id,
    jsonb_build_object('document_id', target_document_id, 'signer_count', signer_count));
  return request_id;
end;
$$;
revoke all on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz,jsonb) from public;
grant execute on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz,jsonb) to authenticated;

create or replace function public.record_electronic_signature(
  target_signer_id uuid,
  target_external_token_hash text,
  target_signer_name text,
  target_signer_email text,
  target_consent boolean,
  target_consent_text_version text,
  target_signature_payload jsonb
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  signature_id uuid;
  actor_id uuid := auth.uid();
  method_value text;
begin
  select * into signer_row from public.signature_signers s where s.id = target_signer_id for update;
  if not found then raise exception 'Signature invitation not found' using errcode = 'P0002'; end if;
  select * into request_row from public.signature_requests r
  where r.id = signer_row.request_id and r.organization_id = signer_row.organization_id for update;
  if not found or request_row.status <> 'open' or request_row.expires_at <= now() then
    raise exception 'Signature request is no longer open' using errcode = '23514';
  end if;
  if signer_row.status not in ('pending','viewed') then
    raise exception 'This signer invitation has already been consumed' using errcode = '23514';
  end if;
  if signer_row.signer_kind = 'internal' then
    if actor_id is null or signer_row.signer_user_id <> actor_id
      or not exists (select 1 from public.organization_memberships m
        where m.organization_id = signer_row.organization_id and m.user_id = actor_id and m.status = 'active') then
      raise exception 'The authenticated signer is not authorized for this invitation' using errcode = '42501';
    end if;
    method_value := 'authenticated_account';
  else
    if target_external_token_hash is null or target_external_token_hash !~ '^[a-f0-9]{64}$'
      or signer_row.access_token_hash is distinct from target_external_token_hash then
      raise exception 'Invalid or already-used signing link' using errcode = '42501';
    end if;
    method_value := 'single_use_link';
  end if;
  if target_consent is distinct from true or target_consent_text_version is null
    or char_length(target_consent_text_version) not between 1 and 80
    or target_signer_name is null or char_length(btrim(target_signer_name)) not between 2 and 160
    or lower(btrim(coalesce(target_signer_email,''))) <> signer_row.signer_email
    or jsonb_typeof(target_signature_payload) <> 'object'
    or octet_length(target_signature_payload::text) > 50000 then
    raise exception 'Consent, signer identity or signature payload is invalid' using errcode = '22023';
  end if;
  if (target_signature_payload ->> 'mode' = 'typed' and
      (jsonb_typeof(target_signature_payload -> 'text') <> 'string' or
       char_length(btrim(target_signature_payload ->> 'text')) not between 2 and 120))
    or (target_signature_payload ->> 'mode' = 'drawn' and
      (jsonb_typeof(target_signature_payload -> 'strokes') <> 'array' or
       jsonb_array_length(target_signature_payload -> 'strokes') not between 1 and 12))
    or target_signature_payload ->> 'mode' not in ('typed','drawn') then
    raise exception 'Unsupported signature representation' using errcode = '22023';
  end if;
  if exists (select 1 from public.signature_signers previous
    where previous.request_id = signer_row.request_id
      and previous.signer_order < signer_row.signer_order and previous.status <> 'signed') then
    raise exception 'Previous signers must complete before this signer' using errcode = '55000';
  end if;
  insert into public.electronic_signatures(
    organization_id, request_id, signer_id, signer_name_snapshot, signer_email_snapshot,
    authentication_method, consent_text_version, consented_at, document_sha256, signature_payload
  ) values (
    signer_row.organization_id, signer_row.request_id, signer_row.id, btrim(target_signer_name),
    signer_row.signer_email, method_value, target_consent_text_version, now(),
    request_row.document_sha256, target_signature_payload
  ) returning id into signature_id;
  update public.signature_signers
  set status = 'signed', signed_at = now(), access_token_hash = null
  where id = signer_row.id;
  insert into public.signature_events(organization_id, request_id, signer_id, event_type, actor_user_id, details)
  values (signer_row.organization_id, signer_row.request_id, signer_row.id, 'signature.signed', actor_id,
    jsonb_build_object('signature_id', signature_id, 'authentication_method', method_value,
      'document_sha256', request_row.document_sha256));
  if not exists (select 1 from public.signature_signers s
    where s.request_id = signer_row.request_id and s.status <> 'signed') then
    update public.signature_requests set status = 'completed', completed_at = now()
    where id = request_row.id;
    insert into public.signature_events(organization_id, request_id, event_type, actor_user_id, details)
    values (signer_row.organization_id, signer_row.request_id, 'signature.request_completed', actor_id,
      jsonb_build_object('signature_count', (select count(*) from public.electronic_signatures e where e.request_id = request_row.id)));
  end if;
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (signer_row.organization_id, actor_id, 'signature.signed', 'electronic_signature', signature_id,
    jsonb_build_object('request_id', signer_row.request_id, 'signer_id', signer_row.id,
      'authentication_method', method_value, 'document_sha256', request_row.document_sha256));
  return signature_id;
end;
$$;
revoke all on function public.record_electronic_signature(uuid,text,text,text,boolean,text,jsonb) from public;
grant execute on function public.record_electronic_signature(uuid,text,text,text,boolean,text,jsonb) to authenticated, service_role;)
  ),
  check ((status = 'signed' and signed_at is not null) or (status <> 'signed' and signed_at is null)),
  check (viewed_at is null or viewed_at >= invited_at)
);
create index signature_signers_request_order_idx
  on public.signature_signers(request_id, signer_order);
create index signature_signers_user_idx
  on public.signature_signers(organization_id, signer_user_id) where signer_user_id is not null;

create or replace function public.is_valid_signature_payload(payload jsonb)
returns boolean language plpgsql immutable
set search_path = pg_catalog, public
as $$
declare
  stroke jsonb;
  point jsonb;
begin
  if payload is null or jsonb_typeof(payload) is distinct from 'object'
    or octet_length(payload::text) > 50000 then return false; end if;
  if payload ->> 'mode' = 'typed' then
    if jsonb_typeof(payload -> 'text') is distinct from 'string' then return false; end if;
    return char_length(btrim(payload ->> 'text')) between 2 and 120;
  end if;
  if payload ->> 'mode' is distinct from 'drawn' then return false; end if;
  if jsonb_typeof(payload -> 'strokes') is distinct from 'array' then return false; end if;
  if jsonb_array_length(payload -> 'strokes') not between 1 and 12 then return false; end if;
  for stroke in select value from jsonb_array_elements(payload -> 'strokes') loop
    if jsonb_typeof(stroke) is distinct from 'array' then return false; end if;
    if jsonb_array_length(stroke) not between 2 and 150 then return false; end if;
    for point in select value from jsonb_array_elements(stroke) loop
      if jsonb_typeof(point) is distinct from 'object' then return false; end if;
      if jsonb_typeof(point -> 'x') is distinct from 'number'
        or jsonb_typeof(point -> 'y') is distinct from 'number' then return false; end if;
      if (point ->> 'x')::numeric not between 0 and 1
        or (point ->> 'y')::numeric not between 0 and 1 then return false; end if;
    end loop;
  end loop;
  return true;
end;
$$;
revoke all on function public.is_valid_signature_payload(jsonb) from public;
grant execute on function public.is_valid_signature_payload(jsonb) to authenticated, service_role;
create table public.electronic_signatures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  request_id uuid not null,
  signer_id uuid not null,
  signer_name_snapshot text not null check (char_length(btrim(signer_name_snapshot)) between 2 and 160),
  signer_email_snapshot text not null,
  authentication_method text not null check (authentication_method in ('authenticated_account','single_use_link')),
  consent_text_version text not null,
  consented_at timestamptz not null,
  signed_at timestamptz not null default now(),
  document_sha256 text not null check (document_sha256 ~ '^[a-f0-9]{64}$'),
  signature_payload jsonb not null check (public.is_valid_signature_payload(signature_payload)),
  signature_payload_sha256 text generated always as
    (encode(digest(signature_payload::text, 'sha256'), 'hex')) stored,
  created_at timestamptz not null default now(),
  unique (signer_id),
  unique (id, organization_id),
  foreign key (request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, request_id, organization_id)
    references public.signature_signers(id, request_id, organization_id) on delete restrict
);
create index electronic_signatures_request_idx
  on public.electronic_signatures(request_id, signed_at);

create table public.signature_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  request_id uuid not null,
  signer_id uuid,
  event_type text not null check (event_type in (
    'signature.request_created','signature.signer_invited','signature.signer_viewed',
    'signature.signed','signature.declined','signature.revoked',
    'signature.expired','signature.request_completed','signature.request_cancelled'
  )),
  actor_user_id uuid references auth.users(id) on delete set null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, request_id, organization_id)
    references public.signature_signers(id, request_id, organization_id) on delete restrict
);
create index signature_events_request_idx on public.signature_events(request_id, created_at desc);

-- A request can only point to a version of its own source document.
create or replace function public.guard_signature_request_source()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare version_document_id uuid;
begin
  select v.document_id into version_document_id
  from public.document_versions v
  where v.id = new.document_version_id and v.organization_id = new.organization_id;
  if not found or version_document_id <> new.document_id then
    raise exception 'Signing version must belong to the selected document and organization' using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' and (
    new.organization_id is distinct from old.organization_id
    or new.document_id is distinct from old.document_id
    or new.document_version_id is distinct from old.document_version_id
    or new.document_sha256 is distinct from old.document_sha256
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
    or new.expires_at is distinct from old.expires_at
    or new.title is distinct from old.title
  ) then
    raise exception 'Signing subject and request details are immutable' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and (old.status <> 'open' or new.status not in ('completed','cancelled','expired')) then
    raise exception 'Invalid signature request transition' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.guard_signature_request_source() from public;
create trigger signature_requests_source_guard
before insert or update on public.signature_requests
for each row execute function public.guard_signature_request_source();

create or replace function public.guard_signature_signer_transition()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Signature signer history cannot be deleted' using errcode = '23514';
  end if;
  if new.id is distinct from old.id
    or new.organization_id is distinct from old.organization_id
    or new.request_id is distinct from old.request_id
    or new.signer_order is distinct from old.signer_order
    or new.signer_kind is distinct from old.signer_kind
    or new.signer_user_id is distinct from old.signer_user_id
    or new.signer_name is distinct from old.signer_name
    or new.signer_email is distinct from old.signer_email
    or new.invited_at is distinct from old.invited_at
    or new.created_at is distinct from old.created_at
    or old.status not in ('pending','viewed')
    or new.status not in ('viewed','signed','declined','revoked','expired') then
    raise exception 'Invalid signature signer transition' using errcode = '23514';
  end if;
  if old.status = 'viewed' and new.status = 'viewed' and new.viewed_at is distinct from old.viewed_at then
    raise exception 'Signer view timestamp is immutable once recorded' using errcode = '23514';
  end if;
  if new.status = 'signed' and new.signed_at is null then
    raise exception 'Signed status requires a signing timestamp' using errcode = '23514';
  end if;
  if new.status <> 'signed' and new.signed_at is not null then
    raise exception 'Only signed participants may have a signing timestamp' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_signature_signer_transition() from public;
create trigger signature_signers_transition_guard
before update or delete on public.signature_signers
for each row execute function public.guard_signature_signer_transition();

create or replace function public.guard_electronic_signature_immutable()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Electronic signature evidence is append-only' using errcode = '23514';
end;
$$;
revoke all on function public.guard_electronic_signature_immutable() from public;
create trigger electronic_signatures_immutable
before update or delete on public.electronic_signatures
for each row execute function public.guard_electronic_signature_immutable();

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
alter table public.electronic_signatures enable row level security;
alter table public.signature_events enable row level security;
revoke all on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events from anon, authenticated;
grant select on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events to authenticated;
grant all on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events to service_role;
create policy signature_requests_select_managers on public.signature_requests
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_signers_select_managers on public.signature_signers
for select to authenticated using (public.can_manage_org(organization_id));
create policy electronic_signatures_select_managers on public.electronic_signatures
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_events_select_managers on public.signature_events
for select to authenticated using (public.can_manage_org(organization_id));

create or replace function public.create_signature_request(
  target_organization_id uuid,
  target_document_id uuid,
  target_document_version_id uuid,
  target_document_sha256 text,
  target_title text,
  target_expires_at timestamptz,
  target_signers jsonb
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_id uuid;
  version_row public.document_versions%rowtype;
  signer jsonb;
  signer_kind_value text;
  signer_email text;
  signer_name text;
  signer_user_id uuid;
  token_hash text;
  signer_id uuid;
  signer_index integer := 0;
  signer_count integer;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to request signatures' using errcode = '42501';
  end if;
  if target_document_sha256 is null or target_document_sha256 !~ '^[a-f0-9]{64}$'
    or target_title is null or char_length(btrim(target_title)) not between 2 and 180
    or target_expires_at <= now() + interval '1 hour'
    or target_expires_at > now() + interval '30 days'
    or jsonb_typeof(target_signers) is distinct from 'array' then
    raise exception 'Invalid signature request details' using errcode = '22023';
  end if;
  signer_count := jsonb_array_length(target_signers);
  if signer_count < 1 or signer_count > 10 then
    raise exception 'A signature request must have between 1 and 10 signers' using errcode = '22023';
  end if;
  perform 1 from public.documents d
  where d.id = target_document_id and d.organization_id = target_organization_id
    and d.status = 'active' and d.archived_at is null
  for share;
  if not found then raise exception 'Active source document not found' using errcode = 'P0002'; end if;
  select * into version_row from public.document_versions v
  where v.id = target_document_version_id and v.document_id = target_document_id
    and v.organization_id = target_organization_id
  for share;
  if not found then raise exception 'Source document version not found' using errcode = 'P0002'; end if;
  if version_row.checksum_sha256 is not null and version_row.checksum_sha256 <> target_document_sha256 then
    raise exception 'Document digest does not match the registered version checksum' using errcode = '23514';
  end if;
  insert into public.signature_requests(
    organization_id, document_id, document_version_id, document_sha256, title,
    created_by, expires_at
  ) values (
    target_organization_id, target_document_id, target_document_version_id,
    target_document_sha256, btrim(target_title), actor_id, target_expires_at
  ) returning id into request_id;
  for signer in select value from jsonb_array_elements(target_signers) loop
    signer_index := signer_index + 1;
    signer_kind_value := signer ->> 'kind';
    signer_name := nullif(btrim(signer ->> 'name'), '');
    signer_email := lower(nullif(btrim(signer ->> 'email'), ''));
    if signer_kind_value not in ('internal','external') or signer_name is null
      or char_length(signer_name) not between 2 and 160
      or signer_email is null or char_length(signer_email) not between 3 and 254
      or signer_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
      raise exception 'Invalid signer identity' using errcode = '22023';
    end if;
    if signer_kind_value = 'internal' then
      if coalesce(signer ->> 'user_id','') !~* '^[0-9a-f-]{36}$' or signer ? 'token_hash' then
        raise exception 'Internal signer must use an authenticated account and no access token' using errcode = '22023';
      end if;
      signer_user_id := (signer ->> 'user_id')::uuid;
      if not exists (
        select 1 from public.organization_memberships m
        join auth.users u on u.id = m.user_id
        where m.organization_id = target_organization_id and m.user_id = signer_user_id
          and m.status = 'active' and lower(u.email) = signer_email
      ) then raise exception 'Internal signer must be an active member with the matching email' using errcode = '42501'; end if;
      token_hash := null;
    else
      if signer ? 'user_id' then raise exception 'External signer cannot be bound to an account' using errcode = '22023'; end if;
      token_hash := signer ->> 'token_hash';
      if token_hash is null or token_hash !~ '^[a-f0-9]{64}$' then
        raise exception 'External signer requires a SHA-256 access-token digest' using errcode = '22023';
      end if;
      signer_user_id := null;
    end if;
    if exists (select 1 from public.signature_signers s where s.request_id = request_id and s.signer_email = signer_email) then
      raise exception 'Signer email addresses must be unique within a request' using errcode = '23505';
    end if;
    insert into public.signature_signers(
      organization_id, request_id, signer_order, signer_kind, signer_user_id,
      signer_name, signer_email, access_token_hash
    ) values (
      target_organization_id, request_id, signer_index, signer_kind_value, signer_user_id,
      signer_name, signer_email, token_hash
    ) returning id into signer_id;
    insert into public.signature_events(organization_id, request_id, signer_id, event_type, actor_user_id, details)
    values (target_organization_id, request_id, signer_id, 'signature.signer_invited', actor_id,
      jsonb_build_object('signer_order', signer_index, 'signer_kind', signer_kind_value));
  end loop;
  insert into public.signature_events(organization_id, request_id, event_type, actor_user_id, details)
  values (target_organization_id, request_id, 'signature.request_created', actor_id,
    jsonb_build_object('document_id', target_document_id, 'document_version_id', target_document_version_id,
      'document_sha256', target_document_sha256, 'signer_count', signer_count, 'expires_at', target_expires_at));
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, actor_id, 'signature.request_created', 'signature_request', request_id,
    jsonb_build_object('document_id', target_document_id, 'signer_count', signer_count));
  return request_id;
end;
$$;
revoke all on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz,jsonb) from public;
grant execute on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz,jsonb) to authenticated;

create or replace function public.record_electronic_signature(
  target_signer_id uuid,
  target_external_token_hash text,
  target_signer_name text,
  target_signer_email text,
  target_consent boolean,
  target_consent_text_version text,
  target_signature_payload jsonb
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  signature_id uuid;
  actor_id uuid := auth.uid();
  method_value text;
begin
  select * into signer_row from public.signature_signers s where s.id = target_signer_id for update;
  if not found then raise exception 'Signature invitation not found' using errcode = 'P0002'; end if;
  select * into request_row from public.signature_requests r
  where r.id = signer_row.request_id and r.organization_id = signer_row.organization_id for update;
  if not found or request_row.status <> 'open' or request_row.expires_at <= now() then
    raise exception 'Signature request is no longer open' using errcode = '23514';
  end if;
  if signer_row.status not in ('pending','viewed') then
    raise exception 'This signer invitation has already been consumed' using errcode = '23514';
  end if;
  if signer_row.signer_kind = 'internal' then
    if actor_id is null or signer_row.signer_user_id <> actor_id
      or not exists (select 1 from public.organization_memberships m
        where m.organization_id = signer_row.organization_id and m.user_id = actor_id and m.status = 'active') then
      raise exception 'The authenticated signer is not authorized for this invitation' using errcode = '42501';
    end if;
    method_value := 'authenticated_account';
  else
    if target_external_token_hash is null or target_external_token_hash !~ '^[a-f0-9]{64}$'
      or signer_row.access_token_hash is distinct from target_external_token_hash then
      raise exception 'Invalid or already-used signing link' using errcode = '42501';
    end if;
    method_value := 'single_use_link';
  end if;
  if target_consent is distinct from true or target_consent_text_version is null
    or char_length(target_consent_text_version) not between 1 and 80
    or target_consent_text_version <> request_row.consent_text_version
    or not public.is_valid_signature_payload(target_signature_payload)
    or target_signer_name is null or char_length(btrim(target_signer_name)) not between 2 and 160
    or lower(btrim(coalesce(target_signer_email,''))) <> signer_row.signer_email
    or jsonb_typeof(target_signature_payload) <> 'object'
    or octet_length(target_signature_payload::text) > 50000 then
    raise exception 'Consent, signer identity or signature payload is invalid' using errcode = '22023';
  end if;
  if (target_signature_payload ->> 'mode' = 'typed' and
      (jsonb_typeof(target_signature_payload -> 'text') is distinct from 'string' or
       char_length(btrim(target_signature_payload ->> 'text')) not between 2 and 120))
    or (target_signature_payload ->> 'mode' = 'drawn' and
      (jsonb_typeof(target_signature_payload -> 'strokes') is distinct from 'array' or
       jsonb_array_length(target_signature_payload -> 'strokes') not between 1 and 12))
    or target_signature_payload ->> 'mode' not in ('typed','drawn') then
    raise exception 'Unsupported signature representation' using errcode = '22023';
  end if;
  if exists (select 1 from public.signature_signers previous
    where previous.request_id = signer_row.request_id
      and previous.signer_order < signer_row.signer_order and previous.status <> 'signed') then
    raise exception 'Previous signers must complete before this signer' using errcode = '55000';
  end if;
  insert into public.electronic_signatures(
    organization_id, request_id, signer_id, signer_name_snapshot, signer_email_snapshot,
    authentication_method, consent_text_version, consented_at, document_sha256, signature_payload
  ) values (
    signer_row.organization_id, signer_row.request_id, signer_row.id, btrim(target_signer_name),
    signer_row.signer_email, method_value, target_consent_text_version, now(),
    request_row.document_sha256, target_signature_payload
  ) returning id into signature_id;
  update public.signature_signers
  set status = 'signed', signed_at = now(), access_token_hash = null
  where id = signer_row.id;
  insert into public.signature_events(organization_id, request_id, signer_id, event_type, actor_user_id, details)
  values (signer_row.organization_id, signer_row.request_id, signer_row.id, 'signature.signed', actor_id,
    jsonb_build_object('signature_id', signature_id, 'authentication_method', method_value,
      'document_sha256', request_row.document_sha256));
  if not exists (select 1 from public.signature_signers s
    where s.request_id = signer_row.request_id and s.status <> 'signed') then
    update public.signature_requests set status = 'completed', completed_at = now()
    where id = request_row.id;
    insert into public.signature_events(organization_id, request_id, event_type, actor_user_id, details)
    values (signer_row.organization_id, signer_row.request_id, 'signature.request_completed', actor_id,
      jsonb_build_object('signature_count', (select count(*) from public.electronic_signatures e where e.request_id = request_row.id)));
  end if;
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (signer_row.organization_id, actor_id, 'signature.signed', 'electronic_signature', signature_id,
    jsonb_build_object('request_id', signer_row.request_id, 'signer_id', signer_row.id,
      'authentication_method', method_value, 'document_sha256', request_row.document_sha256));
  return signature_id;
end;
$$;
revoke all on function public.record_electronic_signature(uuid,text,text,text,boolean,text,jsonb) from public;
grant execute on function public.record_electronic_signature(uuid,text,text,text,boolean,text,jsonb) to authenticated, service_role;)
  ),
  check ((status = 'signed' and signed_at is not null) or (status <> 'signed' and signed_at is null)),
  check (viewed_at is null or viewed_at >= invited_at)
);
create index signature_signers_request_order_idx
  on public.signature_signers(request_id, signer_order);
create index signature_signers_user_idx
  on public.signature_signers(organization_id, signer_user_id) where signer_user_id is not null;

create table public.electronic_signatures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  request_id uuid not null,
  signer_id uuid not null,
  signer_name_snapshot text not null check (char_length(btrim(signer_name_snapshot)) between 2 and 160),
  signer_email_snapshot text not null,
  authentication_method text not null check (authentication_method in ('authenticated_account','single_use_link')),
  consent_text_version text not null,
  consented_at timestamptz not null,
  signed_at timestamptz not null default now(),
  document_sha256 text not null check (document_sha256 ~ '^[a-f0-9]{64}$'),
  signature_payload jsonb not null check (
    jsonb_typeof(signature_payload) = 'object'
    and octet_length(signature_payload::text) <= 50000
    and (
      (signature_payload ->> 'mode' = 'typed'
        and jsonb_typeof(signature_payload -> 'text') = 'string'
        and char_length(btrim(signature_payload ->> 'text')) between 2 and 120)
      or
      (signature_payload ->> 'mode' = 'drawn'
        and jsonb_typeof(signature_payload -> 'strokes') = 'array'
        and jsonb_array_length(signature_payload -> 'strokes') between 1 and 12)
    )
  ),
  signature_payload_sha256 text generated always as
    (encode(digest(signature_payload::text, 'sha256'), 'hex')) stored,
  created_at timestamptz not null default now(),
  unique (signer_id),
  unique (id, organization_id),
  foreign key (request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, request_id, organization_id)
    references public.signature_signers(id, request_id, organization_id) on delete restrict
);
create index electronic_signatures_request_idx
  on public.electronic_signatures(request_id, signed_at);

create table public.signature_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  request_id uuid not null,
  signer_id uuid,
  event_type text not null check (event_type in (
    'signature.request_created','signature.signer_invited','signature.signer_viewed',
    'signature.signed','signature.declined','signature.revoked',
    'signature.expired','signature.request_completed','signature.request_cancelled'
  )),
  actor_user_id uuid references auth.users(id) on delete set null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  foreign key (signer_id, request_id, organization_id)
    references public.signature_signers(id, request_id, organization_id) on delete restrict
);
create index signature_events_request_idx on public.signature_events(request_id, created_at desc);

-- A request can only point to a version of its own source document.
create or replace function public.guard_signature_request_source()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare version_document_id uuid;
begin
  select v.document_id into version_document_id
  from public.document_versions v
  where v.id = new.document_version_id and v.organization_id = new.organization_id;
  if not found or version_document_id <> new.document_id then
    raise exception 'Signing version must belong to the selected document and organization' using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' and (
    new.organization_id is distinct from old.organization_id
    or new.document_id is distinct from old.document_id
    or new.document_version_id is distinct from old.document_version_id
    or new.document_sha256 is distinct from old.document_sha256
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
    or new.expires_at is distinct from old.expires_at
    or new.title is distinct from old.title
  ) then
    raise exception 'Signing subject and request details are immutable' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and (old.status <> 'open' or new.status not in ('completed','cancelled','expired')) then
    raise exception 'Invalid signature request transition' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.guard_signature_request_source() from public;
create trigger signature_requests_source_guard
before insert or update on public.signature_requests
for each row execute function public.guard_signature_request_source();

create or replace function public.guard_signature_signer_transition()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Signature signer history cannot be deleted' using errcode = '23514';
  end if;
  if new.id is distinct from old.id
    or new.organization_id is distinct from old.organization_id
    or new.request_id is distinct from old.request_id
    or new.signer_order is distinct from old.signer_order
    or new.signer_kind is distinct from old.signer_kind
    or new.signer_user_id is distinct from old.signer_user_id
    or new.signer_name is distinct from old.signer_name
    or new.signer_email is distinct from old.signer_email
    or new.invited_at is distinct from old.invited_at
    or new.created_at is distinct from old.created_at
    or old.status not in ('pending','viewed')
    or new.status not in ('viewed','signed','declined','revoked','expired') then
    raise exception 'Invalid signature signer transition' using errcode = '23514';
  end if;
  if old.status = 'viewed' and new.status = 'viewed' and new.viewed_at is distinct from old.viewed_at then
    raise exception 'Signer view timestamp is immutable once recorded' using errcode = '23514';
  end if;
  if new.status = 'signed' and new.signed_at is null then
    raise exception 'Signed status requires a signing timestamp' using errcode = '23514';
  end if;
  if new.status <> 'signed' and new.signed_at is not null then
    raise exception 'Only signed participants may have a signing timestamp' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_signature_signer_transition() from public;
create trigger signature_signers_transition_guard
before update or delete on public.signature_signers
for each row execute function public.guard_signature_signer_transition();

create or replace function public.guard_electronic_signature_immutable()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Electronic signature evidence is append-only' using errcode = '23514';
end;
$$;
revoke all on function public.guard_electronic_signature_immutable() from public;
create trigger electronic_signatures_immutable
before update or delete on public.electronic_signatures
for each row execute function public.guard_electronic_signature_immutable();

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
alter table public.electronic_signatures enable row level security;
alter table public.signature_events enable row level security;
revoke all on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events from anon, authenticated;
grant select on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events to authenticated;
grant all on public.signature_requests, public.signature_signers, public.electronic_signatures, public.signature_events to service_role;
create policy signature_requests_select_managers on public.signature_requests
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_signers_select_managers on public.signature_signers
for select to authenticated using (public.can_manage_org(organization_id));
create policy electronic_signatures_select_managers on public.electronic_signatures
for select to authenticated using (public.can_manage_org(organization_id));
create policy signature_events_select_managers on public.signature_events
for select to authenticated using (public.can_manage_org(organization_id));

create or replace function public.create_signature_request(
  target_organization_id uuid,
  target_document_id uuid,
  target_document_version_id uuid,
  target_document_sha256 text,
  target_title text,
  target_expires_at timestamptz,
  target_signers jsonb
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_id uuid;
  version_row public.document_versions%rowtype;
  signer jsonb;
  signer_kind_value text;
  signer_email text;
  signer_name text;
  signer_user_id uuid;
  token_hash text;
  signer_id uuid;
  signer_index integer := 0;
  signer_count integer;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to request signatures' using errcode = '42501';
  end if;
  if target_document_sha256 is null or target_document_sha256 !~ '^[a-f0-9]{64}$'
    or target_title is null or char_length(btrim(target_title)) not between 2 and 180
    or target_expires_at <= now() + interval '1 hour'
    or target_expires_at > now() + interval '30 days'
    or jsonb_typeof(target_signers) <> 'array' then
    raise exception 'Invalid signature request details' using errcode = '22023';
  end if;
  signer_count := jsonb_array_length(target_signers);
  if signer_count < 1 or signer_count > 10 then
    raise exception 'A signature request must have between 1 and 10 signers' using errcode = '22023';
  end if;
  perform 1 from public.documents d
  where d.id = target_document_id and d.organization_id = target_organization_id
    and d.status = 'active' and d.archived_at is null
  for share;
  if not found then raise exception 'Active source document not found' using errcode = 'P0002'; end if;
  select * into version_row from public.document_versions v
  where v.id = target_document_version_id and v.document_id = target_document_id
    and v.organization_id = target_organization_id
  for share;
  if not found then raise exception 'Source document version not found' using errcode = 'P0002'; end if;
  if version_row.checksum_sha256 is not null and version_row.checksum_sha256 <> target_document_sha256 then
    raise exception 'Document digest does not match the registered version checksum' using errcode = '23514';
  end if;
  insert into public.signature_requests(
    organization_id, document_id, document_version_id, document_sha256, title,
    created_by, expires_at
  ) values (
    target_organization_id, target_document_id, target_document_version_id,
    target_document_sha256, btrim(target_title), actor_id, target_expires_at
  ) returning id into request_id;
  for signer in select value from jsonb_array_elements(target_signers) loop
    signer_index := signer_index + 1;
    signer_kind_value := signer ->> 'kind';
    signer_name := nullif(btrim(signer ->> 'name'), '');
    signer_email := lower(nullif(btrim(signer ->> 'email'), ''));
    if signer_kind_value not in ('internal','external') or signer_name is null
      or char_length(signer_name) not between 2 and 160
      or signer_email is null or char_length(signer_email) not between 3 and 254
      or signer_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
      raise exception 'Invalid signer identity' using errcode = '22023';
    end if;
    if signer_kind_value = 'internal' then
      if coalesce(signer ->> 'user_id','') !~* '^[0-9a-f-]{36}$' or signer ? 'token_hash' then
        raise exception 'Internal signer must use an authenticated account and no access token' using errcode = '22023';
      end if;
      signer_user_id := (signer ->> 'user_id')::uuid;
      if not exists (
        select 1 from public.organization_memberships m
        join auth.users u on u.id = m.user_id
        where m.organization_id = target_organization_id and m.user_id = signer_user_id
          and m.status = 'active' and lower(u.email) = signer_email
      ) then raise exception 'Internal signer must be an active member with the matching email' using errcode = '42501'; end if;
      token_hash := null;
    else
      if signer ? 'user_id' then raise exception 'External signer cannot be bound to an account' using errcode = '22023'; end if;
      token_hash := signer ->> 'token_hash';
      if token_hash is null or token_hash !~ '^[a-f0-9]{64}$' then
        raise exception 'External signer requires a SHA-256 access-token digest' using errcode = '22023';
      end if;
      signer_user_id := null;
    end if;
    if exists (select 1 from public.signature_signers s where s.request_id = request_id and s.signer_email = signer_email) then
      raise exception 'Signer email addresses must be unique within a request' using errcode = '23505';
    end if;
    insert into public.signature_signers(
      organization_id, request_id, signer_order, signer_kind, signer_user_id,
      signer_name, signer_email, access_token_hash
    ) values (
      target_organization_id, request_id, signer_index, signer_kind_value, signer_user_id,
      signer_name, signer_email, token_hash
    ) returning id into signer_id;
    insert into public.signature_events(organization_id, request_id, signer_id, event_type, actor_user_id, details)
    values (target_organization_id, request_id, signer_id, 'signature.signer_invited', actor_id,
      jsonb_build_object('signer_order', signer_index, 'signer_kind', signer_kind_value));
  end loop;
  insert into public.signature_events(organization_id, request_id, event_type, actor_user_id, details)
  values (target_organization_id, request_id, 'signature.request_created', actor_id,
    jsonb_build_object('document_id', target_document_id, 'document_version_id', target_document_version_id,
      'document_sha256', target_document_sha256, 'signer_count', signer_count, 'expires_at', target_expires_at));
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, actor_id, 'signature.request_created', 'signature_request', request_id,
    jsonb_build_object('document_id', target_document_id, 'signer_count', signer_count));
  return request_id;
end;
$$;
revoke all on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz,jsonb) from public;
grant execute on function public.create_signature_request(uuid,uuid,uuid,text,text,timestamptz,jsonb) to authenticated;

create or replace function public.record_electronic_signature(
  target_signer_id uuid,
  target_external_token_hash text,
  target_signer_name text,
  target_signer_email text,
  target_consent boolean,
  target_consent_text_version text,
  target_signature_payload jsonb
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  signature_id uuid;
  actor_id uuid := auth.uid();
  method_value text;
begin
  select * into signer_row from public.signature_signers s where s.id = target_signer_id for update;
  if not found then raise exception 'Signature invitation not found' using errcode = 'P0002'; end if;
  select * into request_row from public.signature_requests r
  where r.id = signer_row.request_id and r.organization_id = signer_row.organization_id for update;
  if not found or request_row.status <> 'open' or request_row.expires_at <= now() then
    raise exception 'Signature request is no longer open' using errcode = '23514';
  end if;
  if signer_row.status not in ('pending','viewed') then
    raise exception 'This signer invitation has already been consumed' using errcode = '23514';
  end if;
  if signer_row.signer_kind = 'internal' then
    if actor_id is null or signer_row.signer_user_id <> actor_id
      or not exists (select 1 from public.organization_memberships m
        where m.organization_id = signer_row.organization_id and m.user_id = actor_id and m.status = 'active') then
      raise exception 'The authenticated signer is not authorized for this invitation' using errcode = '42501';
    end if;
    method_value := 'authenticated_account';
  else
    if target_external_token_hash is null or target_external_token_hash !~ '^[a-f0-9]{64}$'
      or signer_row.access_token_hash is distinct from target_external_token_hash then
      raise exception 'Invalid or already-used signing link' using errcode = '42501';
    end if;
    method_value := 'single_use_link';
  end if;
  if target_consent is distinct from true or target_consent_text_version is null
    or char_length(target_consent_text_version) not between 1 and 80
    or target_signer_name is null or char_length(btrim(target_signer_name)) not between 2 and 160
    or lower(btrim(coalesce(target_signer_email,''))) <> signer_row.signer_email
    or jsonb_typeof(target_signature_payload) <> 'object'
    or octet_length(target_signature_payload::text) > 50000 then
    raise exception 'Consent, signer identity or signature payload is invalid' using errcode = '22023';
  end if;
  if (target_signature_payload ->> 'mode' = 'typed' and
      (jsonb_typeof(target_signature_payload -> 'text') <> 'string' or
       char_length(btrim(target_signature_payload ->> 'text')) not between 2 and 120))
    or (target_signature_payload ->> 'mode' = 'drawn' and
      (jsonb_typeof(target_signature_payload -> 'strokes') <> 'array' or
       jsonb_array_length(target_signature_payload -> 'strokes') not between 1 and 12))
    or target_signature_payload ->> 'mode' not in ('typed','drawn') then
    raise exception 'Unsupported signature representation' using errcode = '22023';
  end if;
  if exists (select 1 from public.signature_signers previous
    where previous.request_id = signer_row.request_id
      and previous.signer_order < signer_row.signer_order and previous.status <> 'signed') then
    raise exception 'Previous signers must complete before this signer' using errcode = '55000';
  end if;
  insert into public.electronic_signatures(
    organization_id, request_id, signer_id, signer_name_snapshot, signer_email_snapshot,
    authentication_method, consent_text_version, consented_at, document_sha256, signature_payload
  ) values (
    signer_row.organization_id, signer_row.request_id, signer_row.id, btrim(target_signer_name),
    signer_row.signer_email, method_value, target_consent_text_version, now(),
    request_row.document_sha256, target_signature_payload
  ) returning id into signature_id;
  update public.signature_signers
  set status = 'signed', signed_at = now(), access_token_hash = null
  where id = signer_row.id;
  insert into public.signature_events(organization_id, request_id, signer_id, event_type, actor_user_id, details)
  values (signer_row.organization_id, signer_row.request_id, signer_row.id, 'signature.signed', actor_id,
    jsonb_build_object('signature_id', signature_id, 'authentication_method', method_value,
      'document_sha256', request_row.document_sha256));
  if not exists (select 1 from public.signature_signers s
    where s.request_id = signer_row.request_id and s.status <> 'signed') then
    update public.signature_requests set status = 'completed', completed_at = now()
    where id = request_row.id;
    insert into public.signature_events(organization_id, request_id, event_type, actor_user_id, details)
    values (signer_row.organization_id, signer_row.request_id, 'signature.request_completed', actor_id,
      jsonb_build_object('signature_count', (select count(*) from public.electronic_signatures e where e.request_id = request_row.id)));
  end if;
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (signer_row.organization_id, actor_id, 'signature.signed', 'electronic_signature', signature_id,
    jsonb_build_object('request_id', signer_row.request_id, 'signer_id', signer_row.id,
      'authentication_method', method_value, 'document_sha256', request_row.document_sha256));
  return signature_id;
end;
$$;
revoke all on function public.record_electronic_signature(uuid,text,text,text,boolean,text,jsonb) from public;
grant execute on function public.record_electronic_signature(uuid,text,text,text,boolean,text,jsonb) to authenticated, service_role;