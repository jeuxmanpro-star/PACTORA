#!/usr/bin/env bash
set -euo pipefail

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

organization_id="$(psql -v ON_ERROR_STOP=1 -Atqc "select id from public.organizations where slug = 'pactora-test-org'")"
if [[ -z "$organization_id" ]]; then
  echo "Expense concurrency organization was not found." >&2
  exit 1
fi

expense_id="$(psql -v ON_ERROR_STOP=1 -Atq <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
with supplier as (
  insert into public.business_contacts (organization_id, kind, display_name, created_by)
  values ('$organization_id', 'supplier', 'Concurrent expense supplier', auth.uid())
  returning id
)
select public.create_expense_with_lines(
  '$organization_id',
  (select id from supplier),
  'supplies',
  'Concurrent outgoing payment fixture',
  current_date,
  current_date,
  'XOF',
  'Concurrency test',
  '[{"description":"Concurrent expense","quantity":1,"unit_price_minor":15000,"tax_rate":0}]'::jsonb
);
SQL
)"
if [[ -z "$expense_id" ]]; then
  echo "Concurrent expense fixture could not be created." >&2
  exit 1
fi

# Promote a separate organization member; the expense creator must never self-approve.
psql -v ON_ERROR_STOP=1 -q <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
select public.update_org_member(
  '$organization_id',
  '20000000-0000-4000-8000-000000000002',
  'manager',
  'active'
);
SQL

psql -v ON_ERROR_STOP=1 -q <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}', false) as claims \\gset
select public.approve_expense('$organization_id', '$expense_id');
SQL

# Restore the member fixture after approval; payment concurrency is tested as owner.
psql -v ON_ERROR_STOP=1 -q <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
select public.update_org_member(
  '$organization_id',
  '20000000-0000-4000-8000-000000000002',
  'member',
  'active'
);
SQL

record_outgoing_payment() {
  psql -v ON_ERROR_STOP=1 -Atq <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
select public.record_expense_payment(
  '$organization_id', '$expense_id', 10000, current_date,
  'mobile_money', null, 'Concurrent outgoing payment'
);
SQL
}

if record_outgoing_payment >"$tmp_dir/first.out" 2>&1; then
  echo "accepted" >"$tmp_dir/first.result"
else
  echo "rejected" >"$tmp_dir/first.result"
fi &
first_pid=$!

if record_outgoing_payment >"$tmp_dir/second.out" 2>&1; then
  echo "accepted" >"$tmp_dir/second.result"
else
  echo "rejected" >"$tmp_dir/second.result"
fi &
second_pid=$!

wait "$first_pid"
wait "$second_pid"

accepted="$(awk '$0 == "accepted" { count++ } END { print count + 0 }' "$tmp_dir"/*.result)"
if [[ "$accepted" -ne 1 ]]; then
  echo "Expected exactly one concurrent 10,000 XOF outgoing payment to be accepted; got $accepted." >&2
  cat "$tmp_dir"/*.out >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 <<SQL
select 1 / case when
  (select count(*) = 1 and sum(amount_minor) = 10000
   from public.expense_payments where expense_id = '$expense_id')
  and
  (select status = 'partially_paid'
   from public.expenses where id = '$expense_id')
then 1 else 0 end;
SQL

echo "Concurrent outgoing-payment cap assertions passed."
