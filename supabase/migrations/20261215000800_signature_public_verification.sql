-- Public verification exposes only integrity metadata for a finalized PDF.
-- Bearer tokens are random, stored only as SHA-256 digests, and revocable.

create table public.signature_public_verifications (
  id uuid primary key default gen_random_uuid(),
  finalization_id uuid not null references public.signature_pdf_finalizations(id) on delete restrict,
  token_sha256 text not null unique check (token_sha256 ~ '^[a-f0-9]{64}$'),
  status text not null default 'active' check (status in ('active','revoked')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint signature_public_verifications_state check (
    (status = 'active' and revoked_at is null)
    or (status = 'revoked' and revoked_at is not null)
  )
);

create unique index signature_public_verifications_one_active_per_finalization
  on public.signature_public_verifications(finalization_id)
  where status = 'active';

create index signature_public_verifications_finalization_idx
  on public.signature_public_verifications(finalization_id, created_at desc);

alter table public.signature_public_verifications enable row level security;
revoke all on public.signature_public_verifications from anon, authenticated;
grant select on public.signature_public_verifications to authenticated;

create policy signature_public_verifications_select_managers
on public.signature_public_verifications for select to authenticated
using (
  exists (
    select 1
    from public.signature_pdf_finalizations f
    where f.id = signature_public_verifications.finalization_id
      and public.can_manage_org(f.organization_id)
  )
);

-- No public table grants or policies are created. Public lookups run through a
-- server-only service-role client after hashing a high-entropy bearer token.
