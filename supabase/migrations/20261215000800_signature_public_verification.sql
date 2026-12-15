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

create or replace function public.create_signature_public_verification(
  target_finalization_id uuid,
  target_token_sha256 text
)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
  verification_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_token_sha256 is null or target_token_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'A valid token digest is required' using errcode = '22023';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;

  if not found or finalization_row.status <> 'ready'
     or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'Finalized document is unavailable' using errcode = '42501';
  end if;

  update public.signature_public_verifications
  set status = 'revoked', revoked_at = now()
  where finalization_id = finalization_row.id and status = 'active';

  insert into public.signature_public_verifications(finalization_id, token_sha256, created_by)
  values (finalization_row.id, target_token_sha256, actor_id)
  returning id into verification_id;

  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    finalization_row.organization_id, actor_id, 'signature_public_verification.created',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object('verification_id', verification_id, 'previous_links_revoked', true)
  );
  return verification_id;
end;
$$;

create or replace function public.revoke_signature_public_verification(
  target_verification_id uuid
)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  verification_row public.signature_public_verifications%rowtype;
  finalization_row public.signature_pdf_finalizations%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into verification_row
  from public.signature_public_verifications
  where id = target_verification_id
  for update;
  if not found then
    raise exception 'Verification link is unavailable' using errcode = 'P0002';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = verification_row.finalization_id
  for update;
  if not found or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'Verification link is unavailable' using errcode = '42501';
  end if;

  if verification_row.status = 'revoked' then return; end if;
  update public.signature_public_verifications
  set status = 'revoked', revoked_at = now()
  where id = verification_row.id;

  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    finalization_row.organization_id, actor_id, 'signature_public_verification.revoked',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object('verification_id', verification_row.id)
  );
end;
$$;

revoke all on function public.create_signature_public_verification(uuid, text) from public;
revoke all on function public.revoke_signature_public_verification(uuid) from public;
grant execute on function public.create_signature_public_verification(uuid, text) to authenticated;
grant execute on function public.revoke_signature_public_verification(uuid) to authenticated;
