-- Single-flight coordination prevents duplicate external fetches and quota charges.
create table public.link_preview_fetch_locks (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  url_hash text not null check (url_hash ~ '^[a-f0-9]{64}$'),
  owner_token uuid not null,
  lease_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, url_hash)
);
create index link_preview_fetch_locks_expiry_idx
  on public.link_preview_fetch_locks(lease_expires_at);

alter table public.link_preview_fetch_locks enable row level security;
revoke all on public.link_preview_fetch_locks from public, anon, authenticated;
grant all on public.link_preview_fetch_locks to service_role;

create or replace function public.acquire_link_preview_fetch_lock(
  target_organization_id uuid,
  target_url_hash text,
  target_owner_token uuid,
  target_lease_seconds integer default 15
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare acquired boolean := false;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role required for link preview fetch locks' using errcode = '42501';
  end if;
  if target_organization_id is null
     or target_url_hash is null or target_url_hash !~ '^[a-f0-9]{64}$'
     or target_owner_token is null
     or target_lease_seconds is null or target_lease_seconds not between 5 and 60 then
    raise exception 'Invalid link preview fetch lock parameters' using errcode = '22023';
  end if;

  insert into public.link_preview_fetch_locks as locks (
    organization_id, url_hash, owner_token, lease_expires_at
  ) values (
    target_organization_id, target_url_hash, target_owner_token,
    now() + make_interval(secs => target_lease_seconds)
  )
  on conflict (organization_id, url_hash)
  do update set
    owner_token = excluded.owner_token,
    lease_expires_at = excluded.lease_expires_at
  where locks.lease_expires_at <= now()
  returning true into acquired;

  return coalesce(acquired, false);
end;
$$;

create or replace function public.release_link_preview_fetch_lock(
  target_organization_id uuid,
  target_url_hash text,
  target_owner_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare released boolean := false;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role required for link preview fetch locks' using errcode = '42501';
  end if;
  if target_organization_id is null
     or target_url_hash is null or target_url_hash !~ '^[a-f0-9]{64}$'
     or target_owner_token is null then
    raise exception 'Invalid link preview fetch lock parameters' using errcode = '22023';
  end if;

  delete from public.link_preview_fetch_locks
  where organization_id = target_organization_id
    and url_hash = target_url_hash
    and owner_token = target_owner_token
  returning true into released;

  return coalesce(released, false);
end;
$$;

revoke all on function public.acquire_link_preview_fetch_lock(uuid, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.release_link_preview_fetch_lock(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.acquire_link_preview_fetch_lock(uuid, text, uuid, integer) to service_role;
grant execute on function public.release_link_preview_fetch_lock(uuid, text, uuid) to service_role;
