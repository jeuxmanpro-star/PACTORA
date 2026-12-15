-- Revocable public verification for finalized Pactora Sign PDFs.
-- The public bearer token is high entropy; only its SHA-256 digest is persisted.

create table public.signature_public_verifications (
  id uuid primary key default gen_random_uuid(),
  finalization_id uuid not null references public.signature_pdf_finalizations(id) on delete restrict,
  public_reference text not null unique check (public_reference ~ '^PCT-SIG-[A-F0-9]{8}$'),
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
    select 1 from public.signature_pdf_finalizations f
    where f.id = signature_public_verifications.finalization_id
      and public.can_manage_org(f.organization_id)
  )
);

create or replace function public.create_signature_public_verification(
  target_finalization_id uuid,
  target_token_sha256 text,
  target_public_reference text
)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  finalization_row public.signature_pdf_finalizations%rowtype;
  request_row public.signature_requests%rowtype;
  verification_id uuid;
  signer_total integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_token_sha256 is null or target_token_sha256 !~ '^[a-f0-9]{64}$'
     or target_public_reference is null or target_public_reference !~ '^PCT-SIG-[A-F0-9]{8}$' then
    raise exception 'A valid token digest and public reference are required' using errcode = '22023';
  end if;

  select * into finalization_row
  from public.signature_pdf_finalizations
  where id = target_finalization_id
  for update;
  if not found or finalization_row.status <> 'ready'
     or not public.can_manage_org(finalization_row.organization_id) then
    raise exception 'Finalized document is unavailable' using errcode = '42501';
  end if;

  select * into request_row
  from public.signature_requests
  where id = finalization_row.signature_request_id
    and organization_id = finalization_row.organization_id
  for share;
  if not found or request_row.status <> 'completed' or request_row.completed_at is null then
    raise exception 'Only a completed signature request can be publicly verified' using errcode = '55000';
  end if;

  select count(*) into signer_total
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and s.status = 'signed' and s.consented_at is not null
    and s.consent_version is not null and s.signed_at is not null
    and s.typed_signature_name is not null;
  if signer_total = 0 or signer_total <> (
    select count(*) from public.signature_signers s
    where s.signature_request_id = request_row.id
      and s.organization_id = request_row.organization_id
  ) then
    raise exception 'Complete signer evidence is required' using errcode = '23514';
  end if;

  update public.signature_public_verifications
  set status = 'revoked', revoked_at = now()
  where finalization_id = finalization_row.id and status = 'active';

  insert into public.signature_public_verifications(
    finalization_id, public_reference, token_sha256, created_by
  ) values (
    finalization_row.id, target_public_reference, target_token_sha256, actor_id
  ) returning id into verification_id;

  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    finalization_row.organization_id, actor_id, 'signature_public_verification.created',
    'signature_pdf_finalization', finalization_row.id,
    jsonb_build_object('verification_id', verification_id, 'public_reference', target_public_reference)
  );
  return verification_id;
end;
$$;

create or replace function public.revoke_signature_public_verification(target_verification_id uuid)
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
    jsonb_build_object('verification_id', verification_row.id, 'public_reference', verification_row.public_reference)
  );
end;
$$;

create or replace function public.resolve_signature_public_verification(raw_token text)
returns jsonb
language plpgsql security definer
stable
set search_path = pg_catalog, public
as $$
declare
  token_digest text;
  result jsonb;
begin
  if raw_token is null or char_length(raw_token) <> 43
     or raw_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  token_digest := encode(public.digest(raw_token, 'sha256'), 'hex');

  select jsonb_build_object(
    'verification_id', f.id,
    'public_reference', v.public_reference,
    'final_pdf_sha256', f.final_pdf_sha256,
    'source_document_sha256', f.source_document_sha256,
    'evidence_sha256', f.evidence_sha256,
    'byte_size', f.byte_size,
    'page_count', f.page_count,
    'placed_graphic_count', f.placed_graphic_count,
    'signer_count', signer_stats.signer_count,
    'completed_at', r.completed_at,
    'finalized_at', f.ready_at
  ) into result
  from public.signature_public_verifications v
  join public.signature_pdf_finalizations f on f.id = v.finalization_id
  join public.signature_requests r
    on r.id = f.signature_request_id and r.organization_id = f.organization_id
  cross join lateral (
    select count(*)::integer as signer_count
    from public.signature_signers s
    where s.signature_request_id = r.id
      and s.organization_id = r.organization_id
      and s.status = 'signed' and s.consented_at is not null
      and s.consent_version is not null and s.signed_at is not null
      and s.typed_signature_name is not null
  ) signer_stats
  where v.token_sha256 = token_digest
    and v.status = 'active'
    and f.status = 'ready'
    and r.status = 'completed'
    and r.completed_at is not null
    and signer_stats.signer_count > 0
    and signer_stats.signer_count = (
      select count(*) from public.signature_signers s
      where s.signature_request_id = r.id and s.organization_id = r.organization_id
    )
  limit 1;

  return result;
end;
$$;

revoke all on function public.create_signature_public_verification(uuid, text, text) from public, anon;
revoke all on function public.revoke_signature_public_verification(uuid) from public, anon;
revoke all on function public.resolve_signature_public_verification(text) from public;
grant execute on function public.create_signature_public_verification(uuid, text, text) to authenticated;
grant execute on function public.revoke_signature_public_verification(uuid) to authenticated;
grant execute on function public.resolve_signature_public_verification(text) to anon, authenticated;
