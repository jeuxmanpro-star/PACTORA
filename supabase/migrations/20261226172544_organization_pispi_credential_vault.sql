create table if not exists public.organization_bank_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider = 'pi_spi'),
  environment text not null default 'sandbox' check (environment = 'sandbox'),
  credentials_ciphertext text not null,
  encryption_iv text not null,
  encryption_tag text not null,
  encryption_version integer not null check (encryption_version = 1),
  status text not null default 'connected' check (status in ('connected', 'error')),
  last_verified_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, provider)
);

comment on table public.organization_bank_connections is
  'Private server-only bank connector credentials. Credential material is AES-256-GCM encrypted by the application and must never be exposed through client APIs.';

alter table public.organization_bank_connections enable row level security;

revoke all on table public.organization_bank_connections from anon, authenticated, service_role;

-- Column grants intentionally exclude ciphertext, IV and authentication tag from SELECT.
-- The server can write encrypted material but signed-in clients can only read safe metadata.
grant select (organization_id, provider, environment, status, last_verified_at, created_at, updated_at)
  on table public.organization_bank_connections to authenticated;
grant insert (organization_id, provider, environment, credentials_ciphertext, encryption_iv, encryption_tag,
  encryption_version, status, last_verified_at, created_by, updated_at)
  on table public.organization_bank_connections to authenticated;
grant update (environment, credentials_ciphertext, encryption_iv, encryption_tag, encryption_version,
  status, last_verified_at, created_by, updated_at)
  on table public.organization_bank_connections to authenticated;
grant delete on table public.organization_bank_connections to authenticated;

create policy organization_bank_connections_manager_read
  on public.organization_bank_connections for select to authenticated
  using (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_bank_connections.organization_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  ));

create policy organization_bank_connections_manager_insert
  on public.organization_bank_connections for insert to authenticated
  with check (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_bank_connections.organization_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  ));

create policy organization_bank_connections_manager_update
  on public.organization_bank_connections for update to authenticated
  using (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_bank_connections.organization_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  ))
  with check (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_bank_connections.organization_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  ));

create policy organization_bank_connections_manager_delete
  on public.organization_bank_connections for delete to authenticated
  using (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_bank_connections.organization_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  ));
