-- Time-limited, revocable sharing for personal document versions.
-- Raw bearer tokens are never stored; only SHA-256 digests are persisted.

create unique index if not exists personal_document_versions_document_id_id_owner_unique
  on public.personal_document_versions(document_id, id, owner_user_id);

create table public.personal_document_shares (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  document_id uuid not null,
  version_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  permission text not null check (permission in ('view','download')),
  expires_at timestamptz not null,
  max_access_count integer not null default 20 check (max_access_count between 1 and 100),
  access_count integer not null default 0 check (access_count >= 0),
  created_at timestamptz not null default now(),
  last_accessed_at timestamptz,
  revoked_at timestamptz,
  constraint personal_document_shares_document_owner_fk
    foreign key (document_id, owner_user_id)
    references public.personal_documents(id, owner_user_id) on delete restrict,
  constraint personal_document_shares_version_document_owner_fk
    foreign key (document_id, version_id, owner_user_id)
    references public.personal_document_versions(document_id, id, owner_user_id) on delete restrict,
  constraint personal_document_shares_expiry check (
    expires_at > created_at and expires_at <= created_at + interval '30 days'
  )
);

create index personal_document_shares_owner_document_idx
  on public.personal_document_shares(owner_user_id, document_id, created_at desc);
create index personal_document_shares_active_expiry_idx
  on public.personal_document_shares(expires_at)
  where revoked_at is null;

alter table public.personal_document_shares enable row level security;
revoke all on public.personal_document_shares from anon, authenticated;
-- The trusted server client manages owner-checked shares; clients never receive these grants.
grant select, insert, update on public.personal_document_shares to service_role;
grant select, insert, update on public.personal_document_shares to service_role;

-- Public links are bearer capabilities. Resolution is only available to trusted server code.
create or replace function public.resolve_personal_document_share(
  p_token_hash text,
  p_download_requested boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  share_row public.personal_document_shares%rowtype;
  document_title text;
  file_original_filename text;
  file_mime_type text;
  file_storage_path text;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required to resolve personal shares'
      using errcode = '42501';
  end if;

  if p_token_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  select * into share_row
  from public.personal_document_shares
  where token_hash = p_token_hash
  for update;

  if not found
    or share_row.revoked_at is not null
    or share_row.expires_at <= now()
    or share_row.access_count >= share_row.max_access_count then
    return null;
  end if;

  if p_download_requested and share_row.permission <> 'download' then
    return null;
  end if;

  select d.title, v.original_filename, v.mime_type, v.storage_path
    into document_title, file_original_filename, file_mime_type, file_storage_path
  from public.personal_documents d
  join public.personal_document_versions v
    on v.document_id = d.id and v.owner_user_id = d.owner_user_id
  where d.id = share_row.document_id
    and d.owner_user_id = share_row.owner_user_id
    and d.status = 'active'
    and v.id = share_row.version_id;

  if not found then
    return null;
  end if;

  update public.personal_document_shares
  set access_count = access_count + 1,
      last_accessed_at = now()
  where id = share_row.id;

  insert into public.personal_document_share_events(share_id, owner_user_id, document_id, event_type)
  values (share_row.id, share_row.owner_user_id, share_row.document_id,
    case when p_download_requested then 'downloaded' else 'viewed' end);

  return jsonb_build_object(
    'title', document_title,
    'original_filename', file_original_filename,
    'mime_type', file_mime_type,
    'storage_path', file_storage_path,
    'permission', share_row.permission,
    'access_count', share_row.access_count + 1,
    'expires_at', share_row.expires_at
  );
end;
$$;
revoke all on function public.resolve_personal_document_share(text, boolean)
from public, anon, authenticated;
grant execute on function public.resolve_personal_document_share(text, boolean) to service_role;


-- Read-only metadata lookup for the public landing page; does not consume an access.
create or replace function public.inspect_personal_document_share(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  share_row public.personal_document_shares%rowtype;
  document_title text;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required to inspect personal shares'
      using errcode = '42501';
  end if;
  if p_token_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  select s.* into share_row
  from public.personal_document_shares s
  join public.personal_documents d
    on d.id = s.document_id and d.owner_user_id = s.owner_user_id
  where s.token_hash = p_token_hash
    and s.revoked_at is null
    and s.expires_at > now()
    and s.access_count < s.max_access_count
    and d.status = 'active';

  if not found then
    return null;
  end if;

  select d.title into document_title
  from public.personal_documents d
  where d.id = share_row.document_id
    and d.owner_user_id = share_row.owner_user_id
    and d.status = 'active';

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'title', document_title,
    'permission', share_row.permission,
    'expires_at', share_row.expires_at,
    'remaining_accesses', share_row.max_access_count - share_row.access_count
  );
end;
$$;
revoke all on function public.inspect_personal_document_share(text)
from public, anon, authenticated;
grant execute on function public.inspect_personal_document_share(text) to service_role;


-- Append-only owner-visible history for successful share lifecycle events.
create unique index if not exists personal_document_shares_id_owner_unique
  on public.personal_document_shares(id, owner_user_id);

create table public.personal_document_share_events (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null,
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  document_id uuid not null,
  event_type text not null check (event_type in ('created','viewed','downloaded','revoked')),
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'
      and not (metadata ?| array['token','token_hash','storage_path','signed_url'])),
  constraint personal_document_share_events_share_owner_fk
    foreign key (share_id, owner_user_id)
    references public.personal_document_shares(id, owner_user_id) on delete restrict,
  constraint personal_document_share_events_document_owner_fk
    foreign key (document_id, owner_user_id)
    references public.personal_documents(id, owner_user_id) on delete restrict
);

create index personal_document_share_events_owner_document_idx
  on public.personal_document_share_events(owner_user_id, document_id, occurred_at desc);
create index personal_document_share_events_share_idx
  on public.personal_document_share_events(share_id, occurred_at desc);

alter table public.personal_document_share_events enable row level security;
revoke all on public.personal_document_share_events from anon;
revoke insert, update, delete on public.personal_document_share_events from authenticated;
grant select on public.personal_document_share_events to authenticated;
grant select, insert on public.personal_document_share_events to service_role;

create policy "Owners can read their personal document share events"
  on public.personal_document_share_events for select to authenticated
  using (owner_user_id = auth.uid());

create or replace function public.reject_personal_document_share_event_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Personal document share events are append-only'
    using errcode = '55000';
end;
$$;

create trigger personal_document_share_events_immutable
before update or delete on public.personal_document_share_events
for each row execute function public.reject_personal_document_share_event_mutation();
revoke all on function public.reject_personal_document_share_event_mutation() from public, anon, authenticated;
