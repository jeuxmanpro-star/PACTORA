\set ON_ERROR_STOP on

reset role;

-- Add dedicated member and viewer identities so later fixtures cannot change their roles.
insert into auth.users (id, email, raw_user_meta_data)
values
  ('40000000-0000-4000-8000-000000000004', 'member@example.test', '{"full_name":"Entitlement Member"}'),
  ('50000000-0000-4000-8000-000000000005', 'entitlement-viewer@example.test', '{"full_name":"Entitlement Viewer"}');

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select invitation_id
from public.create_org_invitation(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'member@example.test',
  'member',
  encode(public.digest('entitlement-member-invite', 'sha256'), 'hex')
) \gset
select invitation_id
from public.create_org_invitation(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'entitlement-viewer@example.test',
  'viewer',
  encode(public.digest('entitlement-viewer-invite', 'sha256'), 'hex')
) \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '40000000-0000-4000-8000-000000000004', false);
select set_config('request.jwt.claims', '{"sub":"40000000-0000-4000-8000-000000000004","email":"member@example.test"}', false);
select public.accept_org_invitation(encode(public.digest('entitlement-member-invite', 'sha256'), 'hex'));

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '50000000-0000-4000-8000-000000000005', false);
select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-000000000005","email":"entitlement-viewer@example.test"}', false);
select public.accept_org_invitation(encode(public.digest('entitlement-viewer-invite', 'sha256'), 'hex'));

reset role;
select set_config(
  'pactora.entitlement.organization',
  (select id::text from public.organizations where slug = 'pactora-test-org'),
  false
);
select set_config('pactora.entitlement.owner', '10000000-0000-4000-8000-000000000001', false);
select set_config('pactora.entitlement.member', '40000000-0000-4000-8000-000000000004', false);
select set_config('pactora.entitlement.viewer', '50000000-0000-4000-8000-000000000005', false);
select set_config('pactora.entitlement.outsider', '30000000-0000-4000-8000-000000000003', false);

-- The public catalog exposes active definitions and plan grants, not subscription usage.
set role anon;
select 1 / case when count(*) = 3 then 1 else 0 end
from public.platform_entitlement_definitions;
select 1 / case when count(*) = 3 then 1 else 0 end
from public.platform_plan_entitlements;

-- Organization members can inspect only their own effective entitlements.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', current_setting('pactora.entitlement.owner'), false);
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('pactora.entitlement.owner'), 'email', 'owner@example.test')::text,
  false
);
select 1 / case when count(*) = 3
  and bool_or(entitlement_key = 'documents_per_month' and value_type = 'quantity' and quantity_limit = 10)
  and bool_or(entitlement_key = 'automation_runs' and is_unlimited)
  and bool_or(entitlement_key = 'advanced_reporting' and value_type = 'boolean' and is_enabled)
  then 1 else 0 end
from public.get_effective_platform_entitlements(current_setting('pactora.entitlement.organization')::uuid);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', current_setting('pactora.entitlement.member'), false);
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('pactora.entitlement.member'), 'email', 'member@example.test')::text,
  false
);
select 1 / case when count(*) = 3 then 1 else 0 end
from public.get_effective_platform_entitlements(current_setting('pactora.entitlement.organization')::uuid);

-- An unrelated identity cannot inspect another organization's effective entitlements.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', current_setting('pactora.entitlement.outsider'), false);
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('pactora.entitlement.outsider'), 'email', 'outsider@example.test')::text,
  false
);
do $test$
begin
  begin
    perform * from public.get_effective_platform_entitlements(
      current_setting('pactora.entitlement.organization')::uuid
    );
    raise exception 'Outsider unexpectedly read organization entitlements';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Usage mutation is server-only; authenticated clients cannot invoke the meter or read raw counters/events.
do $test$
begin
  begin
    perform public.consume_platform_entitlement(
      current_setting('pactora.entitlement.organization')::uuid,
      current_setting('pactora.entitlement.owner')::uuid,
      'documents_per_month', 1, 'forbidden-client-call-001', '{}'::jsonb
    );
    raise exception 'Authenticated client unexpectedly consumed platform entitlement';
  exception when insufficient_privilege then null;
  end;

  begin
    perform count(*) from public.platform_entitlement_usage_events;
    raise exception 'Authenticated client unexpectedly read raw usage events';
  exception when insufficient_privilege then null;
  end;

  begin
    perform count(*) from public.platform_entitlement_usage_counters;
    raise exception 'Authenticated client unexpectedly read usage counters';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- The trusted server role consumes a finite quota using an actor identity verified against organization membership.
reset role;
set role service_role;
select * from public.consume_platform_entitlement(
  current_setting('pactora.entitlement.organization')::uuid,
  current_setting('pactora.entitlement.owner')::uuid,
  'documents_per_month', 4, 'entitlement-documents-use-001',
  '{"module":"documents","operation":"create"}'::jsonb
) \gset

select set_config('pactora.entitlement.usage_event', :'usage_event_id', false);
select 1 / case when :'quantity_used'::bigint = 4 and :'quantity_limit'::bigint = 10
  and :'is_unlimited'::boolean = false then 1 else 0 end;

-- Replaying the same idempotency key returns the original event without incrementing usage.
select * from public.consume_platform_entitlement(
  current_setting('pactora.entitlement.organization')::uuid,
  current_setting('pactora.entitlement.owner')::uuid,
  'documents_per_month', 4, 'entitlement-documents-use-001',
  '{"module":"documents","operation":"create"}'::jsonb
) \gset
select 1 / case when :'quantity_used'::bigint = 4
  and :'usage_event_id' = current_setting('pactora.entitlement.usage_event')
  then 1 else 0 end;

-- A second unique usage event consumes the remaining quota exactly.
select * from public.consume_platform_entitlement(
  current_setting('pactora.entitlement.organization')::uuid,
  current_setting('pactora.entitlement.owner')::uuid,
  'documents_per_month', 6, 'entitlement-documents-use-002',
  '{"module":"documents","operation":"bulk_create"}'::jsonb
) \gset
select 1 / case when :'quantity_used'::bigint = 10 then 1 else 0 end;

do $test$
begin
  begin
    perform public.consume_platform_entitlement(
      current_setting('pactora.entitlement.organization')::uuid,
      current_setting('pactora.entitlement.owner')::uuid,
      'documents_per_month', 1, 'entitlement-documents-over-limit-001', '{}'::jsonb
    );
    raise exception 'Finite entitlement quota was unexpectedly exceeded';
  exception when check_violation then null;
  end;

  begin
    perform public.consume_platform_entitlement(
      current_setting('pactora.entitlement.organization')::uuid,
      current_setting('pactora.entitlement.owner')::uuid,
      'documents_per_month', 5, 'entitlement-documents-use-001', '{}'::jsonb
    );
    raise exception 'Idempotency key was unexpectedly reused with a different quantity';
  exception when check_violation then null;
  end;

  begin
    perform public.consume_platform_entitlement(
      current_setting('pactora.entitlement.organization')::uuid,
      current_setting('pactora.entitlement.owner')::uuid,
      'advanced_reporting', 1, 'entitlement-boolean-invalid-001', '{}'::jsonb
    );
    raise exception 'Boolean entitlement unexpectedly accepted metered usage';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Unlimited quantities are still metered, but do not have a quota ceiling.
select * from public.consume_platform_entitlement(
  current_setting('pactora.entitlement.organization')::uuid,
  current_setting('pactora.entitlement.owner')::uuid,
  'automation_runs', 1000000000, 'entitlement-automation-use-001',
  '{"module":"automation","operation":"execute"}'::jsonb
) \gset
select 1 / case when :'is_unlimited'::boolean and :'quantity_used'::bigint = 1000000000
  then 1 else 0 end;

-- A regular member can consume through the trusted server path; a viewer cannot.
select * from public.consume_platform_entitlement(
  current_setting('pactora.entitlement.organization')::uuid,
  current_setting('pactora.entitlement.member')::uuid,
  'automation_runs', 3, 'entitlement-member-automation-001', '{}'::jsonb
) \gset

do $test$
begin
  begin
    perform public.consume_platform_entitlement(
      current_setting('pactora.entitlement.organization')::uuid,
      current_setting('pactora.entitlement.viewer')::uuid,
      'automation_runs', 1, 'entitlement-viewer-denied-001', '{}'::jsonb
    );
    raise exception 'Viewer unexpectedly consumed platform entitlement';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Plan configuration changes do not rewrite already granted subscription-period snapshots.
update public.platform_plan_entitlements pe
set quantity_limit = 5
from public.platform_entitlement_definitions d, public.platform_billing_plans p
where pe.entitlement_definition_id = d.id
  and pe.plan_id = p.id
  and p.code = 'integration_core'
  and d.entitlement_key = 'documents_per_month';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', current_setting('pactora.entitlement.owner'), false);
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('pactora.entitlement.owner'), 'email', 'owner@example.test')::text,
  false
);
select 1 / case when count(*) = 1
  and bool_and(quantity_limit = 10)
  and bool_and(quantity_used = 10)
  and bool_and(quantity_remaining = 0)
  then 1 else 0 end
from public.get_effective_platform_entitlements(current_setting('pactora.entitlement.organization')::uuid)
where entitlement_key = 'documents_per_month';

-- Raw usage events and granted snapshots are append-only, even for service_role.
reset role;
set role service_role;
do $test$
begin
  begin
    update public.platform_entitlement_usage_events
    set metadata = '{"tampered":true}'::jsonb
    where id = current_setting('pactora.entitlement.usage_event')::uuid;
    raise exception 'Platform entitlement usage history unexpectedly updated';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.platform_entitlement_usage_events
    where id = current_setting('pactora.entitlement.usage_event')::uuid;
    raise exception 'Platform entitlement usage history unexpectedly deleted';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.platform_subscription_entitlements
    set quantity_limit = 1
    where entitlement_key = 'documents_per_month';
    raise exception 'Granted subscription entitlement snapshot unexpectedly updated';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Retired catalog entries remain visible to administrators as subscription history, but viewers do not.
-- Retire the integration plan only after all entitlement tests have used its active catalog entries.
set role service_role;
select set_config(
  'pactora.entitlement.price',
  (select s.price_id::text
   from public.platform_subscriptions s
   join public.platform_billing_accounts a on a.id = s.billing_account_id
   where a.organization_id = current_setting('pactora.entitlement.organization')::uuid
     and s.status = 'active'
   order by s.created_at desc
   limit 1),
  false
);
update public.platform_billing_prices
set is_active = false
where id = current_setting('pactora.entitlement.price')::uuid;
update public.platform_billing_plans
set is_active = false
where id = (select plan_id from public.platform_billing_prices
  where id = current_setting('pactora.entitlement.price')::uuid);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', current_setting('pactora.entitlement.owner'), false);
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('pactora.entitlement.owner'), 'email', 'owner@example.test')::text,
  false
);
do $test$
begin
  if not public.can_read_platform_billing_price_history(current_setting('pactora.entitlement.price')::uuid) then
    raise exception 'Historical price helper denied the active organization owner';
  end if;
  if not public.can_read_platform_billing_plan_history(
    (select plan_id from public.platform_billing_prices
     where id = current_setting('pactora.entitlement.price')::uuid)
  ) then
    raise exception 'Historical plan helper denied the active organization owner';
  end if;
  if (select count(*) from public.platform_billing_prices
      where id = current_setting('pactora.entitlement.price')::uuid) <> 1 then
    raise exception 'Organization owner cannot read its subscribed historical price';
  end if;
  if (select count(*) from public.platform_billing_plans p
      join public.platform_billing_prices price on price.plan_id = p.id
      where price.id = current_setting('pactora.entitlement.price')::uuid) <> 1 then
    raise exception 'Organization owner cannot read its subscribed historical plan';
  end if;
  if (select count(*) from public.platform_billing_plans
      where code = 'integration_core' and is_active) <> 0 then
    raise exception 'Retired plan unexpectedly remains in the public catalog';
  end if;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', current_setting('pactora.entitlement.viewer'), false);
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('pactora.entitlement.viewer'), 'email', 'entitlement-viewer@example.test')::text,
  false
);
do $test$
begin
  if (select count(*) from public.platform_billing_prices
      where id = current_setting('pactora.entitlement.price')::uuid) <> 0
     or (select count(*) from public.platform_billing_plans
      where code = 'integration_core') <> 0 then
    raise exception 'Viewer unexpectedly read administrator-only subscription price history';
  end if;
end;
$test$;

reset role;
