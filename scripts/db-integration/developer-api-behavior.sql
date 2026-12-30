\set ON_ERROR_STOP on

-- This test runs after assertions.sql has created pactora-test-org and its owner identity.
select id as api_test_org_id
from public.organizations
where slug = 'pactora-test-org'
\gset
select encode(public.digest('integration-api-secret', 'sha256'), 'hex') as api_test_secret_hash
\gset
select encode(public.digest('integration-idempotency-key', 'sha256'), 'hex') as api_test_idempotency_hash
\gset
select encode(public.digest('integration-contact-payload', 'sha256'), 'hex') as api_test_request_hash
\gset
select encode(public.digest('different-contact-payload', 'sha256'), 'hex') as api_test_other_request_hash
\gset

insert into public.organization_api_keys(
  organization_id, name, key_prefix, secret_hash, permissions, created_by
) values (
  :'api_test_org_id', 'API integration test', 'pact_live_test',
  :'api_test_secret_hash', array['contacts:read','contacts:write','forms:read','forms:write'],
  '10000000-0000-4000-8000-000000000001'
);

select set_config('pactora.test.api_secret_hash', :'api_test_secret_hash', false);
select set_config('pactora.test.api_org_id', :'api_test_org_id', false);

create temporary table api_contact_first as
select * from public.api_v1_create_business_contact_idempotent(
  current_setting('pactora.test.api_secret_hash'),
  :'api_test_idempotency_hash',
  :'api_test_request_hash',
  'customer',
  'Idempotent integration contact',
  'integration@example.test',
  null,
  null,
  'Test address'
);

create temporary table api_contact_replay as
select * from public.api_v1_create_business_contact_idempotent(
  current_setting('pactora.test.api_secret_hash'),
  :'api_test_idempotency_hash',
  :'api_test_request_hash',
  'customer',
  'Idempotent integration contact',
  'integration@example.test',
  null,
  null,
  'Test address'
);

create temporary table api_contact_conflict as
select * from public.api_v1_create_business_contact_idempotent(
  current_setting('pactora.test.api_secret_hash'),
  :'api_test_idempotency_hash',
  :'api_test_other_request_hash',
  'customer',
  'Different integration contact',
  'other@example.test',
  null,
  null,
  'Other address'
);

do $test$
declare
  first_state text;
  replay_state text;
  conflict_state text;
  first_id text;
  replay_id text;
  created_count integer;
begin
  select state, response_body -> 'data' ->> 'id'
    into first_state, first_id from api_contact_first;
  select state, response_body -> 'data' ->> 'id'
    into replay_state, replay_id from api_contact_replay;
  select state into conflict_state from api_contact_conflict;
  select count(*) into created_count
    from public.business_contacts
    where display_name = 'Idempotent integration contact'
      and organization_id = current_setting('pactora.test.api_org_id')::uuid;

  if first_state <> 'created' then raise exception 'First idempotent API call did not create the contact'; end if;
  if replay_state <> 'replay' or replay_id is distinct from first_id then
    raise exception 'Idempotent retry did not replay the original contact';
  end if;
  if conflict_state <> 'conflict' then raise exception 'Reusing an idempotency key with a different body was not rejected'; end if;
  if created_count <> 1 then raise exception 'Idempotent retries created % contacts instead of one', created_count; end if;
end;
$test$;

-- A still-leased request must remain in progress and must not create a second contact.
select encode(public.digest('integration-processing-key', 'sha256'), 'hex') as api_processing_key_hash \gset
select encode(public.digest('integration-processing-payload', 'sha256'), 'hex') as api_processing_request_hash \gset
insert into public.organization_api_idempotency(
  api_key_id, organization_id, operation, idempotency_key_hash, request_hash,
  state, lease_until, expires_at
)
select id, organization_id, 'contacts.create', :'api_processing_key_hash',
  :'api_processing_request_hash', 'processing', now() + interval '2 minutes', now() + interval '24 hours'
from public.organization_api_keys where secret_hash = :'api_test_secret_hash';

create temporary table api_contact_in_progress as
select * from public.api_v1_create_business_contact_idempotent(
  current_setting('pactora.test.api_secret_hash'),
  :'api_processing_key_hash',
  :'api_processing_request_hash',
  'customer',
  'Must not be duplicated while processing',
  'processing@example.test',
  null,
  null,
  'Test address'
);

do $test$
begin
  if (select state from api_contact_in_progress) <> 'processing' then
    raise exception 'An active idempotency lease was not reported as processing';
  end if;
  if (select count(*) from public.business_contacts
      where organization_id = current_setting('pactora.test.api_org_id')::uuid
        and display_name = 'Must not be duplicated while processing') <> 0 then
    raise exception 'A second contact was created while the original request was processing';
  end if;
end;
$test$;


-- Published-form submission: validate, create once, replay safely, reject changed payload.
insert into public.organization_forms(
  id, organization_id, title, description, form_schema, status, public_slug,
  created_by, updated_by, published_at
) values (
  '20000000-0000-4000-8000-000000000001',
  :'api_test_org_id',
  'API integration form', 'Form fixture',
  '{"version":1,"fields":[{"id":"email","type":"email","label":"Email","required":true}]}'::jsonb,
  'published', 'api-integration-form',
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  now()
);

select encode(public.digest('integration-form-submit-key', 'sha256'), 'hex') as api_form_idempotency_hash \gset
select encode(public.digest('{"email":"form@example.test"}', 'sha256'), 'hex') as api_form_request_hash \gset
select encode(public.digest('{"email":"different@example.test"}', 'sha256'), 'hex') as api_form_other_request_hash \gset

create temporary table api_form_submission_first as
select * from public.api_v1_submit_organization_form(
  current_setting('pactora.test.api_secret_hash'),
  '20000000-0000-4000-8000-000000000001',
  :'api_form_idempotency_hash',
  :'api_form_request_hash',
  '{"email":"form@example.test"}'::jsonb
);
create temporary table api_form_submission_replay as
select * from public.api_v1_submit_organization_form(
  current_setting('pactora.test.api_secret_hash'),
  '20000000-0000-4000-8000-000000000001',
  :'api_form_idempotency_hash',
  :'api_form_request_hash',
  '{"email":"form@example.test"}'::jsonb
);
create temporary table api_form_submission_conflict as
select * from public.api_v1_submit_organization_form(
  current_setting('pactora.test.api_secret_hash'),
  '20000000-0000-4000-8000-000000000001',
  :'api_form_idempotency_hash',
  :'api_form_other_request_hash',
  '{"email":"different@example.test"}'::jsonb
);

do $test$
declare first_state text; replay_state text; conflict_state text; first_id text; replay_id text; submission_count integer;
begin
  select state, response_body -> 'data' ->> 'id' into first_state, first_id from api_form_submission_first;
  select state, response_body -> 'data' ->> 'id' into replay_state, replay_id from api_form_submission_replay;
  select state into conflict_state from api_form_submission_conflict;
  select count(*) into submission_count from public.organization_form_submissions
    where form_id = '20000000-0000-4000-8000-000000000001';
  if first_state <> 'created' then raise exception 'API form submission was not created'; end if;
  if replay_state <> 'replay' or replay_id is distinct from first_id then raise exception 'API form submission did not replay'; end if;
  if conflict_state <> 'conflict' then raise exception 'API form submission key conflict was not rejected'; end if;
  if submission_count <> 1 then raise exception 'API form retries created % submissions instead of one', submission_count; end if;
end;
$test$;

create temporary table api_rate_first as
select * from public.consume_organization_api_rate_limit(current_setting('pactora.test.api_secret_hash'), 2, 60);
create temporary table api_rate_second as
select * from public.consume_organization_api_rate_limit(current_setting('pactora.test.api_secret_hash'), 2, 60);
create temporary table api_rate_third as
select * from public.consume_organization_api_rate_limit(current_setting('pactora.test.api_secret_hash'), 2, 60);

do $test$
begin
  if not (select allowed from api_rate_first) or not (select allowed from api_rate_second) then
    raise exception 'API quota rejected a request below the configured limit';
  end if;
  if (select allowed from api_rate_third) then
    raise exception 'API quota accepted a request above the configured limit';
  end if;
end;
$test$;
