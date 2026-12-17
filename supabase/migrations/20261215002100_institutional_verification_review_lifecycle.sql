-- Trusted institutional review lifecycle.
-- Organization members may submit self-declared data, but only a server-side
-- service-role integration can record an independent review decision.

create unique index organization_verification_review_reference_uidx
  on public.organization_verification_profiles(review_reference)
  where review_reference is not null;

alter table public.organization_verification_profiles
  add constraint organization_verification_provider_pair_check
  check (
    (provider_key is null and provider_subject is null)
    or (provider_key is not null and provider_subject is not null)
  ),
  add constraint organization_verification_verified_evidence_check
  check (
    verification_status <> 'verified'
    or (
      provider_key is not null
      and provider_subject is not null
      and provider_verified_at is not null
      and provider_evidence_sha256 is not null
      and reviewed_at is not null
      and review_reference is not null
    )
  );

create or replace function public.guard_organization_verification_profile_mutations()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  review_rpc boolean := current_setting('pactora.verification_review_rpc', true) = 'true';
begin
  if tg_op = 'DELETE' then
    raise exception 'Institutional identity profiles cannot be deleted'
      using errcode = '55000';
  end if;

  if tg_op = 'INSERT' then
    if new.verification_status <> 'draft'
       or new.reviewed_at is not null
       or new.review_reference is not null
       or new.provider_key is not null
       or new.provider_subject is not null
       or new.provider_verified_at is not null
       or new.provider_evidence_sha256 is not null then
      raise exception 'Institutional profiles must begin as unreviewed drafts'
        using errcode = '23514';
    end if;
    return new;
  end if;

  if old.verification_status in ('verified','rejected')
     and new.updated_at is distinct from old.updated_at then
    raise exception 'Terminal institutional decisions cannot be reopened through profile saving'
      using errcode = '55000';
  end if;

  if old.verification_status not in ('draft','needs_information')
     and (
       new.legal_name is distinct from old.legal_name
       or new.entity_type is distinct from old.entity_type
       or new.registration_country is distinct from old.registration_country
       or new.registration_number is distinct from old.registration_number
       or new.tax_identifier is distinct from old.tax_identifier
       or new.registered_address is distinct from old.registered_address
       or new.contact_email is distinct from old.contact_email
       or new.contact_phone is distinct from old.contact_phone
       or new.website_url is distinct from old.website_url
     ) then
    raise exception 'Submitted or decided institutional identity data is immutable'
      using errcode = '55000';
  end if;

  if new.verification_status is distinct from old.verification_status
     or new.reviewed_at is distinct from old.reviewed_at
     or new.review_reference is distinct from old.review_reference
     or new.provider_key is distinct from old.provider_key
     or new.provider_subject is distinct from old.provider_subject
     or new.provider_verified_at is distinct from old.provider_verified_at
     or new.provider_evidence_sha256 is distinct from old.provider_evidence_sha256 then
    if review_rpc then
      if old.verification_status <> 'submitted'
         or new.verification_status not in ('needs_information','verified','rejected') then
        raise exception 'Institutional review transition is not allowed'
          using errcode = '55000';
      end if;
    elsif old.verification_status in ('draft','needs_information')
       and new.verification_status = 'submitted'
       and new.reviewed_at is null
       and new.review_reference is not distinct from old.review_reference
       and new.provider_key is null
       and new.provider_subject is null
       and new.provider_verified_at is null
       and new.provider_evidence_sha256 is null then
      -- The existing owner/admin submission RPC may move an editable draft
      -- into the review queue, but it cannot decide the review.
      null;
    else
      raise exception 'Only the trusted review RPC can decide an institutional profile'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create trigger organization_verification_profile_mutation_guard
before insert or update or delete on public.organization_verification_profiles
for each row execute function public.guard_organization_verification_profile_mutations();

create or replace function public.review_organization_verification_profile(
  target_organization_id uuid,
  target_decision text,
  target_review_reference text,
  target_reason_code text default null,
  target_provider_key text default null,
  target_provider_subject text default null,
  target_provider_verified_at timestamptz default null,
  target_provider_evidence_sha256 text default null
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  profile_row public.organization_verification_profiles%rowtype;
  normalized_reference text := nullif(trim(target_review_reference), '');
  normalized_reason text := nullif(trim(target_reason_code), '');
  normalized_provider_key text := nullif(lower(trim(target_provider_key)), '');
  normalized_provider_subject text := nullif(trim(target_provider_subject), '');
  normalized_digest text := nullif(lower(trim(target_provider_evidence_sha256)), '');
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Trusted verification service role required'
      using errcode = '42501';
  end if;

  if target_decision is null or target_decision not in ('needs_information','verified','rejected')
     or normalized_reference is null
     or char_length(normalized_reference) not between 3 and 120
     or normalized_reference !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]*$' then
    raise exception 'Invalid institutional review decision or reference'
      using errcode = '22023';
  end if;

  if target_decision in ('needs_information','rejected')
     and (normalized_reason is null or normalized_reason not in (
       'missing_evidence','registry_mismatch','unsupported_jurisdiction',
       'manual_review_required','other'
     )) then
    raise exception 'A supported review reason is required'
      using errcode = '22023';
  end if;

  if target_decision = 'verified' then
    if normalized_reason is not null
       or normalized_provider_key is null
       or normalized_provider_key !~ '^[a-z0-9][a-z0-9_-]{1,49}$'
       or normalized_provider_subject is null
       or char_length(normalized_provider_subject) not between 2 and 200
       or target_provider_verified_at is null
       or target_provider_verified_at > now() + interval '5 minutes'
       or normalized_digest is null
       or normalized_digest !~ '^[a-f0-9]{64}$' then
      raise exception 'Verified status requires a complete provider attestation'
        using errcode = '22023';
    end if;
  elsif normalized_provider_key is not null
     or normalized_provider_subject is not null
     or target_provider_verified_at is not null
     or normalized_digest is not null then
    raise exception 'Provider attestation fields are only valid for verified decisions'
      using errcode = '22023';
  end if;

  select * into profile_row
  from public.organization_verification_profiles
  where organization_id = target_organization_id
  for update;

  if not found then
    raise exception 'Institutional identity profile not found'
      using errcode = 'P0002';
  end if;
  if profile_row.verification_status <> 'submitted' then
    raise exception 'Only a submitted institutional profile can be reviewed'
      using errcode = '55000';
  end if;
  if target_decision = 'verified'
     and target_provider_verified_at < profile_row.submitted_at then
    raise exception 'Provider attestation predates the submitted profile'
      using errcode = '22023';
  end if;

  perform set_config('pactora.verification_review_rpc','true',true);
  update public.organization_verification_profiles
  set verification_status = target_decision,
      reviewed_at = now(),
      review_reference = normalized_reference,
      provider_key = case when target_decision = 'verified' then normalized_provider_key else null end,
      provider_subject = case when target_decision = 'verified' then normalized_provider_subject else null end,
      provider_verified_at = case when target_decision = 'verified' then target_provider_verified_at else null end,
      provider_evidence_sha256 = case when target_decision = 'verified' then normalized_digest else null end,
      updated_at = now()
  where organization_id = target_organization_id;

  insert into public.organization_verification_events(
    organization_id, actor_user_id, event_type, status_before, status_after, metadata
  ) values (
    target_organization_id,
    null,
    case target_decision
      when 'needs_information' then 'information_requested'
      when 'verified' then 'verified'
      else 'rejected'
    end,
    'submitted',
    target_decision,
    jsonb_strip_nulls(jsonb_build_object(
      'review_reference', normalized_reference,
      'reason_code', normalized_reason,
      'provider_key', normalized_provider_key,
      'provider_evidence_sha256', normalized_digest
    ))
  );

  return target_decision;
end;
$$;

revoke all on function public.review_organization_verification_profile(uuid,text,text,text,text,text,timestamptz,text)
  from public, anon, authenticated;
grant execute on function public.review_organization_verification_profile(uuid,text,text,text,text,text,timestamptz,text)
  to service_role;

-- The table is read through its RLS policy and written only by SECURITY DEFINER RPCs.
revoke insert, update, delete on public.organization_verification_profiles from anon, authenticated, service_role;
