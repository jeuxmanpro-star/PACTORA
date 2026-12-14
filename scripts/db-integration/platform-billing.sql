\set ON_ERROR_STOP on

-- Platform billing integration tests use the identities and organizations created by assertions.sql.
-- All platform-side financial fixtures are isolated from tenant sales/treasury tables.

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.upsert_platform_billing_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'billing@example.test',
  'PACTORA Test Organization Ltd',
  'BF'
) as billing_account_id \gset

select 1 / case when count(*) = 1
  and min(billing_email) = 'billing@example.test'
  and min(country_code) = 'BF'
  then 1 else 0 end
from public.platform_billing_accounts
where id = :'billing_account_id';

-- Repeating an unchanged billing identity is a no-op and must not duplicate audit events.
select public.upsert_platform_billing_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'billing@example.test',
  'PACTORA Test Organization Ltd',
  'BF'
);
select 1 / case when count(*) = 1
  and bool_and(metadata ? 'changed_fields')
  and not bool_or(metadata::text like '%billing@example.test%')
  then 1 else 0 end
from public.platform_billing_audit_events
where billing_account_id = :'billing_account_id'
  and event_type = 'platform_billing.account_updated';

-- Only the trusted service role can create plans, subscriptions, invoices and payment attempts.
reset role;
set role service_role;
insert into public.platform_billing_plans (code, name, description, is_active)
values ('integration_core', 'Integration Core', 'Automated database test plan', true)
returning id as billing_plan_id \gset

insert into public.platform_entitlement_definitions (
  entitlement_key, name, description, value_type, unit, is_active
) values
  ('documents_per_month', 'Documents per month', 'Monthly document creation allowance', 'quantity', 'documents', true),
  ('automation_runs', 'Automation runs', 'Automation execution allowance', 'quantity', 'runs', true),
  ('advanced_reporting', 'Advanced reporting', 'Access to advanced reporting tools', 'boolean', null, true);

insert into public.platform_plan_entitlements (
  plan_id, entitlement_definition_id, is_enabled, quantity_limit, is_unlimited
)
select :'billing_plan_id'::uuid, id, true, 10, false
from public.platform_entitlement_definitions
where entitlement_key = 'documents_per_month'
union all
select :'billing_plan_id'::uuid, id, true, null, true
from public.platform_entitlement_definitions
where entitlement_key = 'automation_runs'
union all
select :'billing_plan_id'::uuid, id, true, null, false
from public.platform_entitlement_definitions
where entitlement_key = 'advanced_reporting';

insert into public.platform_billing_prices (
  plan_id, currency, amount_minor, billing_interval, interval_count,
  version, is_active, valid_from
) values (
  :'billing_plan_id', 'XOF', 5000, 'month', 1, 1, true, now() - interval '1 day'
) returning id as billing_price_id \gset

insert into public.platform_subscriptions (
  billing_account_id, price_id, status
) values (
  :'billing_account_id', :'billing_price_id', 'incomplete'
) returning id as platform_subscription_id \gset

insert into public.platform_billing_invoices (
  billing_account_id, subscription_id, invoice_number, currency,
  subtotal_minor, tax_minor, total_minor, status, issue_date, due_date, period_start, period_end
) values (
  :'billing_account_id', :'platform_subscription_id', 'PLAT-TEST-0001', 'XOF',
  5000, 0, 5000, 'draft', current_date, current_date + 7, now() - interval '1 month', now() - interval '1 second'
) returning id as platform_invoice_id
\gset

update public.platform_billing_invoices
set status = 'open'
where id = :'platform_invoice_id';

select set_config('pactora.test.billing_account', :'billing_account_id', false);
select set_config('pactora.test.invoice', :'platform_invoice_id', false);
do $test$
begin
  begin
    insert into public.platform_payment_attempts (
      billing_account_id, invoice_id, provider_code, idempotency_key, amount_minor, currency
    ) values (
      current_setting('pactora.test.billing_account')::uuid,
      current_setting('pactora.test.invoice')::uuid,
      'cinetpay', 'platform-billing-wrong-amount', 1, 'XOF'
    );
    raise exception 'Mismatched payment amount unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

insert into public.platform_payment_attempts (
  billing_account_id, invoice_id, provider_code, idempotency_key,
  amount_minor, currency, status
) values (
  :'billing_account_id', :'platform_invoice_id', 'cinetpay',
  'platform-billing-integration-001', 5000, 'XOF', 'created'
) returning id as platform_payment_attempt_id \gset

do $test$
begin
  begin
    insert into public.platform_payment_attempts (
      billing_account_id, invoice_id, provider_code, idempotency_key, amount_minor, currency
    ) values (
      current_setting('pactora.test.billing_account')::uuid,
      current_setting('pactora.test.invoice')::uuid,
      'cinetpay', 'platform-billing-integration-001', 5000, 'XOF'
    );
    raise exception 'Duplicate payment idempotency key unexpectedly inserted';
  exception when unique_violation then null;
  end;
end;
$test$;

do $test$
begin
  begin
    insert into public.platform_payment_attempts (
      billing_account_id, invoice_id, provider_code, idempotency_key, amount_minor, currency
    ) values (
      current_setting('pactora.test.billing_account')::uuid,
      current_setting('pactora.test.invoice')::uuid,
      'cinetpay', 'platform-billing-second-pending', 5000, 'XOF'
    );
    raise exception 'Second pending attempt unexpectedly succeeded';
  exception when unique_violation then null;
  end;
end;
$test$;

insert into public.platform_provider_events (
  provider_code, provider_event_id, event_type, event_data,
  payload_sha256, signature_verified_at
) values (
  'cinetpay', 'integration-event-001', 'payment.pending',
  '{"payment_reference":"integration-reference","currency":"XOF"}'::jsonb,
  repeat('a', 64), now()
) returning id as platform_provider_event_id \gset

select set_config('pactora.test.billing_account', :'billing_account_id', false);
select set_config('pactora.test.invoice', :'platform_invoice_id', false);
select set_config('pactora.test.subscription', :'platform_subscription_id', false);
select set_config('pactora.test.payment_attempt', :'platform_payment_attempt_id', false);
select set_config('pactora.test.provider_event', :'platform_provider_event_id', false);
select set_config('pactora.test.price', :'billing_price_id', false);

-- Even the trusted server role may append audit events but cannot rewrite or delete history.
do $test$
begin
  begin
    update public.platform_billing_audit_events
    set metadata = '{"tampered":true}'::jsonb
    where billing_account_id = current_setting('pactora.test.billing_account')::uuid;
    raise exception 'Platform billing audit history unexpectedly updated';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.platform_billing_audit_events
    where billing_account_id = current_setting('pactora.test.billing_account')::uuid;
    raise exception 'Platform billing audit history unexpectedly deleted';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Provider delivery retries with the same event identifier are deduplicated.
do $test$
begin
  begin
    insert into public.platform_provider_events (
      provider_code, provider_event_id, event_type, event_data, payload_sha256, signature_verified_at
    ) values (
      'cinetpay', 'integration-event-001', 'payment.pending',
      '{"duplicate":true}'::jsonb, repeat('b', 64), now()
    );
    raise exception 'Duplicate provider event unexpectedly inserted';
  exception when unique_violation then null;
  end;
end;
$test$;

-- Catalog rows are intentionally public; billing identity and operational ledgers are not.
reset role;
set role anon;
select 1 / case when count(*) = 1 then 1 else 0 end
from public.platform_billing_plans where code = 'integration_core';
select 1 / case when count(*) = 1 then 1 else 0 end
from public.platform_billing_prices where id = :'billing_price_id';

-- The organization owner can read its own subscription, invoice, attempts and audit history.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when
  (select count(*) from public.platform_subscriptions where id = :'platform_subscription_id') = 1
  and (select count(*) from public.platform_billing_invoices where id = :'platform_invoice_id') = 1
  and (select count(*) from public.platform_payment_attempts where id = :'platform_payment_attempt_id') = 1
  and (select count(*) from public.platform_billing_audit_events where billing_account_id = :'billing_account_id') >= 4
  then 1 else 0 end;

-- Authenticated organization owners cannot forge provider events or mutate platform ledgers directly.
do $test$
begin
  begin
    insert into public.platform_payment_attempts (
      billing_account_id, invoice_id, provider_code, idempotency_key, amount_minor, currency
    ) values (
      current_setting('pactora.test.billing_account')::uuid,
      current_setting('pactora.test.invoice')::uuid,
      'cinetpay', 'forged-platform-payment-001', 1, 'XOF'
    );
    raise exception 'Authenticated user unexpectedly inserted a platform payment attempt';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A regular member has no access to platform billing identity or records and cannot edit it.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when
  (select count(*) from public.platform_billing_accounts where id = :'billing_account_id') = 0
  and (select count(*) from public.platform_subscriptions where id = :'platform_subscription_id') = 0
  and (select count(*) from public.platform_billing_invoices where id = :'platform_invoice_id') = 0
  and (select count(*) from public.platform_payment_attempts where id = :'platform_payment_attempt_id') = 0
  and (select count(*) from public.platform_billing_audit_events where billing_account_id = :'billing_account_id') = 0
  then 1 else 0 end;
do $test$
begin
  begin
    perform public.upsert_platform_billing_account(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'member@example.test', 'Unauthorized Member Ltd', 'BF'
    );
    raise exception 'Regular member unexpectedly changed billing identity';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- An unrelated identity cannot enumerate billing accounts, subscriptions or invoice history.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when
  (select count(*) from public.platform_billing_accounts) = 0
  and (select count(*) from public.platform_subscriptions) = 0
  and (select count(*) from public.platform_billing_invoices) = 0
  and (select count(*) from public.platform_payment_attempts) = 0
  and (select count(*) from public.platform_billing_audit_events) = 0
  then 1 else 0 end;

-- Database-level transition guards reject activation before payment confirmation.
reset role;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
set role service_role;
do $test$
begin
  begin
    update public.platform_subscriptions
    set status = 'active',
        current_period_start = (select period_start from public.platform_billing_invoices where id = current_setting('pactora.test.invoice')::uuid),
        current_period_end = (select period_end from public.platform_billing_invoices where id = current_setting('pactora.test.invoice')::uuid)
    where id = current_setting('pactora.test.subscription')::uuid;
    raise exception 'Unpaid subscription activation unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

update public.platform_payment_attempts
set status = 'succeeded', confirmed_at = now(),
    provider_transaction_ref = 'cinetpay-verified-integration-001'
where id = :'platform_payment_attempt_id';

select 1 / case when count(*) = 1
  and bool_and(status = 'paid')
  and bool_and(paid_at is not null)
  then 1 else 0 end
from public.platform_billing_invoices
where id = :'platform_invoice_id';

-- A subscription can activate only after its exact billing period is paid.
update public.platform_subscriptions
set status = 'active',
    current_period_start = (select period_start from public.platform_billing_invoices where id = :'platform_invoice_id'),
    current_period_end = (select period_end from public.platform_billing_invoices where id = :'platform_invoice_id')
where id = :'platform_subscription_id';

select 1 / case when count(*) = 1 and bool_and(status = 'active')
  then 1 else 0 end
from public.platform_subscriptions where id = :'platform_subscription_id';

do $test$
begin
  begin
    update public.platform_subscriptions
    set current_period_end = current_period_end + interval '1 month'
    where id = current_setting('pactora.test.subscription')::uuid;
    raise exception 'Unpaid subscription renewal period unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

do $test$
begin
  begin
    update public.platform_subscriptions
    set status = 'incomplete'
    where id = current_setting('pactora.test.subscription')::uuid;
    raise exception 'Invalid subscription transition unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

-- A paid renewal invoice is required to extend an active subscription period.
insert into public.platform_billing_invoices (
  billing_account_id, subscription_id, invoice_number, currency,
  subtotal_minor, tax_minor, total_minor, status, issue_date, due_date, period_start, period_end
) values (
  :'billing_account_id', :'platform_subscription_id', 'PLAT-TEST-0002', 'XOF',
  5000, 0, 5000, 'draft', current_date, current_date + 7,
  (select current_period_end from public.platform_subscriptions where id = :'platform_subscription_id'),
  (select current_period_end + interval '1 month' from public.platform_subscriptions where id = :'platform_subscription_id')
) returning id as renewal_invoice_id \gset

update public.platform_billing_invoices
set status = 'open'
where id = :'renewal_invoice_id';

insert into public.platform_payment_attempts (
  billing_account_id, invoice_id, provider_code, idempotency_key,
  amount_minor, currency, status
) values (
  :'billing_account_id', :'renewal_invoice_id', 'cinetpay',
  'platform-billing-renewal-001', 5000, 'XOF', 'created'
) returning id as renewal_payment_attempt_id \gset

update public.platform_payment_attempts
set status = 'succeeded', confirmed_at = now(),
    provider_transaction_ref = 'cinetpay-renewal-verified-001'
where id = :'renewal_payment_attempt_id';

update public.platform_subscriptions
set current_period_start = (select period_start from public.platform_billing_invoices where id = :'renewal_invoice_id'),
    current_period_end = (select period_end from public.platform_billing_invoices where id = :'renewal_invoice_id')
where id = :'platform_subscription_id';

select 1 / case when count(*) = 1
  and bool_and(status = 'paid')
  and bool_and(paid_at is not null)
  then 1 else 0 end
from public.platform_billing_invoices where id = :'renewal_invoice_id';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.platform_billing_audit_events
where billing_account_id = :'billing_account_id'
  and event_type = 'platform_billing.subscription_period_changed';

do $test$
begin
  begin
    update public.platform_payment_attempts
    set status = 'failed', confirmed_at = null
    where id = current_setting('pactora.test.payment_attempt')::uuid;
    raise exception 'Invalid payment transition unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

-- Verified provider events have an explicit, retryable processing lifecycle.
update public.platform_provider_events
set processing_status = 'processing', attempt_count = 1
where id = current_setting('pactora.test.provider_event')::uuid;
update public.platform_provider_events
set processing_status = 'processed', processed_at = now()
where id = current_setting('pactora.test.provider_event')::uuid;

do $test$
begin
  begin
    update public.platform_provider_events
    set processing_status = 'failed', processed_at = null
    where id = current_setting('pactora.test.provider_event')::uuid;
    raise exception 'Processed provider event unexpectedly reopened';
  exception when check_violation then null;
  end;
end;
$test$;

-- Provider event evidence (identity, normalized data and payload hash) is immutable.
do $test$
begin
  begin
    update public.platform_provider_events
    set event_data = '{"forged":true}'::jsonb
    where id = current_setting('pactora.test.provider_event')::uuid;
    raise exception 'Provider event evidence unexpectedly changed';
  exception when check_violation then null;
  end;
end;
$test$;

-- Published price terms cannot be edited in place; a new version is required.
do $test$
begin
  begin
    update public.platform_billing_prices
    set amount_minor = 1
    where id = current_setting('pactora.test.price')::uuid;
    raise exception 'Published price unexpectedly changed';
  exception when check_violation then null;
  end;
end;
$test$;

-- Retired catalog entries remain visible to an administrator when they are part of the subscription history.
update public.platform_billing_prices
set is_active = false
where id = current_setting('pactora.test.price')::uuid;
update public.platform_billing_plans
set is_active = false
where id = (select plan_id from public.platform_billing_prices where id = current_setting('pactora.test.price')::uuid);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  if not public.can_read_platform_billing_price_history(current_setting('pactora.test.price')::uuid) then
    raise exception 'Historical price helper denied the active organization owner';
  end if;
  if not public.can_read_platform_billing_plan_history(
    (select plan_id from public.platform_billing_prices where id = current_setting('pactora.test.price')::uuid)
  ) then
    raise exception 'Historical plan helper denied the active organization owner';
  end if;
  if (select count(*) from public.platform_billing_prices where id = current_setting('pactora.test.price')::uuid) <> 1 then
    raise exception 'Organization owner cannot read its subscribed historical price';
  end if;
  if (select count(*) from public.platform_billing_plans p
      join public.platform_billing_prices price on price.plan_id = p.id
      where price.id = current_setting('pactora.test.price')::uuid) <> 1 then
    raise exception 'Organization owner cannot read its subscribed historical plan';
  end if;
  if (select count(*) from public.platform_billing_plans where code = 'integration_core' and is_active) <> 0 then
    raise exception 'Retired plan unexpectedly remains in the public catalog';
  end if;
end;
$test$;

-- A viewer does not inherit administrator-only subscription price history.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when
  (select count(*) from public.platform_billing_prices where id = current_setting('pactora.test.price')::uuid) = 0
  and (select count(*) from public.platform_billing_plans where code = 'integration_core') = 0
  then 1 else 0 end;

reset role;
