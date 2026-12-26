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
grant select, insert, update, delete on table public.organization_bank_connections to service_role;
