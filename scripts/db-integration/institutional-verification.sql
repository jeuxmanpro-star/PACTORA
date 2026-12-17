\set ON_ERROR_STOP on

select id as org_a from public.organizations where slug = 'pactora-test-org' \gset
select id as org_b from public.organizations where slug = 'second-test-org' \gset

-- Institutional review is a separate trust boundary from self-declared identity.
-- The owner of org A submits; only the service role can decide the review.

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.save_organization_verification_profile(
  :'org_a',
  'PACTORA Test Org SARL',
  'company',
  'BF',
  'BF-OUA-2026-001',
  'IFU-TEST-001',
  'Avenue de l’Intégration, Ouagadougou',
  'legal@example.test',
  '+22670000001',
  'https://example.test'
);
select public.submit_organization_verification_profile(:'org_a');

select 1 / case when count(*) = 1
  and min(verification_status) = 'submitted'
  and min(submitted_at) is not null
  and min(reviewed_at) is null
  and min(provider_key) is null
then 1 else 0 end
from public.organization_verification_profiles
where organization_id = :'org_a';

-- Organization administrators cannot approve their own declaration.
do $test$
begin
  begin
    perform public.review_organization_verification_profile(
      current_setting('pactora.test.org_a', true)::uuid,
      'verified', 'self-review-attempt', null, 'registry_demo',
      'subject-001', now(), encode(public.digest('attestation', 'sha256'),'hex')
    );
    raise exception 'An organization member unexpectedly invoked the trusted review RPC';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

select set_config('pactora.test.org_a', :'org_a', false);
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);

select public.review_organization_verification_profile(
  :'org_a',
  'needs_information',
  'review-org-a-001',
  'missing_evidence'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select 1 / case when count(*) = 1
  and min(verification_status) = 'needs_information'
  and min(reviewed_at) is not null
  and min(provider_key) is null
  and min(provider_evidence_sha256) is null
then 1 else 0 end
from public.organization_verification_profiles
where organization_id = :'org_a';

-- A needs-information decision unlocks correction and a fresh submission, not self-approval.
select public.save_organization_verification_profile(
  :'org_a',
  'PACTORA Test Org SARL — updated',
  'company',
  'BF',
  'BF-OUA-2026-001',
  'IFU-TEST-001',
  'Avenue de l’Intégration, Ouagadougou',
  'legal@example.test',
  '+22670000001',
  'https://example.test'
);
select public.submit_organization_verification_profile(:'org_a');

-- A "verified" decision without provider evidence must fail closed.
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
do $test$
begin
  begin
    perform public.review_organization_verification_profile(
      current_setting('pactora.test.org_a')::uuid,
      'verified', 'review-org-a-incomplete', null, null, null, null, null
    );
    raise exception 'Verified status without provider attestation unexpectedly succeeded';
  exception when invalid_parameter_value then null;
  end;
end;
$test$;

select public.review_organization_verification_profile(
  :'org_a',
  'verified',
  'review-org-a-verified-001',
  null,
  'registry_demo',
  'opaque-provider-subject-001',
  now(),
  encode(public.digest('signed-provider-attestation-org-a', 'sha256'), 'hex')
);

-- A second tenant can be rejected independently; decisions cannot cross organizations.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.save_organization_verification_profile(
  :'org_b',
  'Second Test Org Ltd',
  'company',
  'BF',
  'BF-OUA-2026-002',
  null,
  'Rue de la Paix, Ouagadougou',
  'second-legal@example.test',
  null,
  null
);
select public.submit_organization_verification_profile(:'org_b');

reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select public.review_organization_verification_profile(
  :'org_b',
  'rejected',
  'review-org-b-rejected-001',
  'registry_mismatch'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select 1 / case when count(*) = 1
  and min(verification_status) = 'verified'
  and min(provider_key) = 'registry_demo'
  and min(provider_subject) = 'opaque-provider-subject-001'
  and min(provider_verified_at) is not null
  and min(provider_evidence_sha256) = encode(public.digest('signed-provider-attestation-org-a', 'sha256'), 'hex')
then 1 else 0 end
from public.organization_verification_profiles
where organization_id = :'org_a';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 1
  and min(verification_status) = 'rejected'
  and min(provider_key) is null
  and min(provider_evidence_sha256) is null
then 1 else 0 end
from public.organization_verification_profiles
where organization_id = :'org_b';

select set_config('pactora.test.org_b', :'org_b', false);
do $test$
begin
  begin
    perform public.save_organization_verification_profile(
      current_setting('pactora.test.org_b')::uuid,
      'Second Test Org Ltd', 'company', 'BF', 'BF-OUA-2026-002',
      null, 'Rue de la Paix, Ouagadougou', 'second-legal@example.test',
      null, null
    );
    raise exception 'A rejected institutional profile was unexpectedly editable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;

-- Cross-tenant reads remain denied and event metadata contains no declared identity values.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.organization_verification_profiles
where organization_id = :'org_b';

select 1 / case when count(*) = 2
  and bool_and(status_before = 'submitted')
  and bool_and(status_after in ('needs_information','verified'))
  and not bool_or(metadata::text like '%BF-OUA-2026-%')
  and not bool_or(metadata::text like '%legal@example.test%')
  and not bool_or(metadata::text like '%Avenue de l’Intégration%')
then 1 else 0 end
from public.organization_verification_events
where organization_id = :'org_a'
  and event_type in ('information_requested','verified');

-- Duplicate decisions and direct service-role mutations cannot bypass the review RPC.
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
do $test$
begin
  begin
    perform public.review_organization_verification_profile(
      current_setting('pactora.test.org_a')::uuid,
      'rejected', 'review-org-a-duplicate', 'other'
    );
    raise exception 'A terminal verified profile was reviewed twice';
  exception when sqlstate '55000' then null;
  end;

  begin
    update public.organization_verification_profiles
    set verification_status = 'rejected'
    where organization_id = current_setting('pactora.test.org_a')::uuid;
    raise exception 'Direct service-role status mutation unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.organization_verification_profiles
    where organization_id = current_setting('pactora.test.org_a')::uuid;
    raise exception 'Institutional identity profile was unexpectedly deleted';
  exception when insufficient_privilege or sqlstate '55000' then null;
  end;
end;
$test$;

-- Review history is append-only even for privileged application roles.
do $test$
begin
  begin
    update public.organization_verification_events
    set metadata = '{"tampered":true}'::jsonb
    where organization_id = current_setting('pactora.test.org_a')::uuid;
    raise exception 'Institutional review history was unexpectedly mutable';
  exception when insufficient_privilege or sqlstate '55000' then null;
  end;
  begin
    delete from public.organization_verification_events
    where organization_id = current_setting('pactora.test.org_a')::uuid;
    raise exception 'Institutional review history was unexpectedly deletable';
  exception when insufficient_privilege or sqlstate '55000' then null;
  end;
end;
$test$;

reset role;
