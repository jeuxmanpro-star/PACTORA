\set ON_ERROR_STOP on

-- Fixtures are created by scripts/db-integration/assertions.sql:
-- owner A owns pactora-test-org; user B is a viewer in A and owner of second-test-org;
-- user C is not a member of either organization.
select id as org_a from public.organizations where slug = 'pactora-test-org' \gset
select id as org_b from public.organizations where slug = 'second-test-org' \gset

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
select public.create_cash_account(:'org_a', 'Tenant guard A', 'bank', 'XOF', 125000, current_date) as cash_a \gset
select set_config('pactora.test.cash_a', :'cash_a', false);

-- A manager can read the balance of their own account. Opening balances are
-- not projected backwards before their effective date.
select 1 / case
  when public.cash_account_available_balance(:'cash_a', current_date) = 125000::numeric then 1
  else 0
end;
select 1 / case
  when public.cash_account_available_balance(:'cash_a', current_date - 1) = 0::numeric then 1
  else 0
end;

-- User B is only a viewer in organization A but owns organization B.
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}', false);
select public.create_cash_account(:'org_b', 'Tenant guard B', 'bank', 'XOF', 75000, current_date) as cash_b \gset
select set_config('pactora.test.cash_b', :'cash_b', false);

select 1 / case
  when public.cash_account_available_balance(:'cash_b', current_date) = 75000::numeric then 1
  else 0
end;

do $test$
begin
  begin
    perform public.cash_account_available_balance(
      current_setting('pactora.test.cash_a')::uuid, current_date
    );
    raise exception 'A viewer in organization A read a manager-only cash balance';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

-- User A owns organization A, but cannot read organization B's account.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
do $test$
begin
  begin
    perform public.cash_account_available_balance(
      current_setting('pactora.test.cash_b')::uuid, current_date
    );
    raise exception 'An owner read a cash balance from another organization';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

-- A user with no membership cannot read either organization's balance.
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test","role":"authenticated"}', false);
do $test$
begin
  begin
    perform public.cash_account_available_balance(
      current_setting('pactora.test.cash_a')::uuid, current_date
    );
    raise exception 'An outsider read organization A cash balance';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.cash_account_available_balance(
      current_setting('pactora.test.cash_b')::uuid, current_date
    );
    raise exception 'An outsider read organization B cash balance';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

reset role;

-- The RPC is not anonymously executable, and authenticated execution remains
-- guarded by the SECURITY DEFINER body.
select 1 / case
  when not has_function_privilege('anon', 'public.cash_account_available_balance(uuid,date)', 'EXECUTE')
   and has_function_privilege('authenticated', 'public.cash_account_available_balance(uuid,date)', 'EXECUTE')
  then 1 else 0
end;


-- Reconciliation matching is manager-only. A viewer must be rejected before
-- the function probes whether a statement line exists.
select set_config('pactora.test.org_a', :'org_a', false);
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}', false);
do $test$
begin
  begin
    perform public.match_cash_reconciliation_line(
      current_setting('pactora.test.org_a')::uuid,
      gen_random_uuid(),
      'sales_payment',
      gen_random_uuid()
    );
    raise exception 'A viewer invoked the manager-only reconciliation matching RPC';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;
reset role;
