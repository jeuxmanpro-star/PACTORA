-- Organization identity dossier: self-declared data is never treated as independently verified.
create table public.organization_verification_profiles (
  organization_id uuid primary key references public.organizations(id) on delete restrict,
  legal_name text not null,
  entity_type text not null check (entity_type in ('individual_business','sole_proprietorship','company','association','nonprofit','public_institution','other')),
  registration_country char(2) not null check (registration_country ~ '^[A-Z]{2}$'),
  registration_number text not null,
  tax_identifier text,
  registered_address text not null,
  contact_email text not null,
  contact_phone text,
  website_url text,
  declared_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  verification_status text not null default 'draft'
    check (verification_status in ('draft','submitted','needs_information','verified','rejected')),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  review_reference text,
  provider_key text,
  provider_subject text,
  provider_verified_at timestamptz,
  provider_evidence_sha256 text check (provider_evidence_sha256 is null or provider_evidence_sha256 ~ '^[a-f0-9]{64}$'),
  constraint organization_verification_legal_name_length check (char_length(trim(legal_name)) between 2 and 180),
  constraint organization_verification_registration_number_length check (char_length(trim(registration_number)) between 2 and 100),
  constraint organization_verification_address_length check (char_length(trim(registered_address)) between 5 and 300),
  constraint organization_verification_email_length check (char_length(trim(contact_email)) between 5 and 254)
);

create table public.organization_verification_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  actor_user_id uuid,
  event_type text not null check (event_type in ('profile_saved','submitted','information_requested','verified','rejected','provider_check_started','provider_check_completed')),
  status_before text,
  status_after text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index organization_verification_events_org_idx
  on public.organization_verification_events(organization_id, created_at desc);

alter table public.organization_verification_profiles enable row level security;
alter table public.organization_verification_events enable row level security;
revoke all on public.organization_verification_profiles from anon, authenticated;
revoke all on public.organization_verification_events from anon, authenticated;
grant select on public.organization_verification_profiles to authenticated;
grant select on public.organization_verification_events to authenticated;

create policy organization_verification_profiles_member_read
on public.organization_verification_profiles for select to authenticated
using (public.is_org_member(organization_id));
create policy organization_verification_events_admin_read
on public.organization_verification_events for select to authenticated
using (public.is_org_admin(organization_id));

create or replace function public.save_organization_verification_profile(
  target_organization_id uuid,
  target_legal_name text,
  target_entity_type text,
  target_registration_country text,
  target_registration_number text,
  target_tax_identifier text,
  target_registered_address text,
  target_contact_email text,
  target_contact_phone text,
  target_website_url text
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  previous_status text;
begin
  if actor_id is null or not public.is_org_admin(target_organization_id) then
    raise exception 'Active organization administrator required' using errcode = '42501';
  end if;
  if target_legal_name is null or char_length(trim(target_legal_name)) not between 2 and 180
     or target_entity_type not in ('individual_business','sole_proprietorship','company','association','nonprofit','public_institution','other')
     or target_registration_country !~ '^[A-Z]{2}$'
     or target_registration_number is null or char_length(trim(target_registration_number)) not between 2 and 100
     or target_registered_address is null or char_length(trim(target_registered_address)) not between 5 and 300
     or target_contact_email is null or target_contact_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or char_length(target_contact_email) > 254
     or (target_website_url is not null and target_website_url !~* '^https://[^[:space:]]+$') then
    raise exception 'Invalid institutional identity profile' using errcode = '22023';
  end if;

  select verification_status into previous_status
  from public.organization_verification_profiles
  where organization_id = target_organization_id
  for update;

  if previous_status in ('verified','submitted') then
    raise exception 'Submitted or verified identity profiles cannot be edited; request an amendment workflow' using errcode = '55000';
  end if;

  insert into public.organization_verification_profiles (
    organization_id, legal_name, entity_type, registration_country, registration_number,
    tax_identifier, registered_address, contact_email, contact_phone, website_url,
    verification_status, updated_at
  ) values (
    target_organization_id, trim(target_legal_name), target_entity_type, target_registration_country,
    trim(target_registration_number), nullif(trim(target_tax_identifier), ''),
    trim(target_registered_address), lower(trim(target_contact_email)),
    nullif(trim(target_contact_phone), ''), nullif(trim(target_website_url), ''), 'draft', now()
  )
  on conflict (organization_id) do update set
    legal_name = excluded.legal_name, entity_type = excluded.entity_type,
    registration_country = excluded.registration_country,
    registration_number = excluded.registration_number,
    tax_identifier = excluded.tax_identifier,
    registered_address = excluded.registered_address,
    contact_email = excluded.contact_email,
    contact_phone = excluded.contact_phone,
    website_url = excluded.website_url,
    updated_at = now();

  insert into public.organization_verification_events (
    organization_id, actor_user_id, event_type, status_before, status_after, metadata
  ) values (
    target_organization_id, actor_id, 'profile_saved', coalesce(previous_status,'none'), 'draft',
    jsonb_build_object('fields', jsonb_build_array('legal_name','entity_type','registration_country','registration_number','tax_identifier','registered_address','contact_email','contact_phone','website_url'))
  );
  return 'draft';
end;
$$;

create or replace function public.submit_organization_verification_profile(target_organization_id uuid)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  profile_row public.organization_verification_profiles%rowtype;
begin
  if actor_id is null or not public.is_org_admin(target_organization_id) then
    raise exception 'Active organization administrator required' using errcode = '42501';
  end if;
  select * into profile_row from public.organization_verification_profiles
  where organization_id = target_organization_id for update;
  if not found then raise exception 'Save the identity profile before submission' using errcode = 'P0002'; end if;
  if profile_row.verification_status not in ('draft','needs_information') then
    raise exception 'Profile cannot be submitted in its current state' using errcode = '55000';
  end if;
  update public.organization_verification_profiles
  set verification_status = 'submitted', submitted_at = now(), reviewed_at = null
  where organization_id = target_organization_id;
  insert into public.organization_verification_events(
    organization_id, actor_user_id, event_type, status_before, status_after, metadata
  ) values (
    target_organization_id, actor_id, 'submitted', profile_row.verification_status, 'submitted',
    jsonb_build_object('channel','pactora_institutional_verification')
  );
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, actor_id, 'organization.verification.submitted',
    'organization_verification_profile', target_organization_id,
    jsonb_build_object('registration_country', profile_row.registration_country, 'entity_type', profile_row.entity_type));
  return 'submitted';
end;
$$;

revoke all on function public.save_organization_verification_profile(uuid,text,text,text,text,text,text,text,text,text) from public, anon;
revoke all on function public.submit_organization_verification_profile(uuid) from public, anon;
grant execute on function public.save_organization_verification_profile(uuid,text,text,text,text,text,text,text,text,text) to authenticated;
grant execute on function public.submit_organization_verification_profile(uuid) to authenticated;

create or replace function public.prevent_organization_verification_event_mutation()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin raise exception 'Institutional verification events are append-only' using errcode = '55000'; end;
$$;
create trigger organization_verification_events_immutable
before update or delete on public.organization_verification_events
for each row execute function public.prevent_organization_verification_event_mutation();

-- No authenticated path can set verified/rejected or inject a provider attestation.
-- Those transitions are reserved for a future authenticated platform review/provider adapter.
