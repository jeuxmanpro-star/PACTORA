#!/usr/bin/env bash
set -euo pipefail

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

organization_id="$(psql -v ON_ERROR_STOP=1 -Atqc "select id from public.organizations where slug = 'pactora-test-org'")"
if [[ -z "$organization_id" ]]; then
  echo "Payment idempotency concurrency organization was not found." >&2
  exit 1
fi

invoice_id="$(psql -v ON_ERROR_STOP=1 -Atq <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.create_sales_document_with_lines(
  '$organization_id', null, 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Concurrent payment idempotency fixture',
  '[{"description":"Concurrent idempotency payment","quantity":1,"unit_price_minor":20000,"tax_rate":0}]'::jsonb
);
SQL
)"

if [[ -z "$invoice_id" ]]; then
  echo "Could not create the payment idempotency concurrency invoice." >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 -q <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
update public.sales_documents set status = 'sent'
where organization_id = '$organization_id' and id = '$invoice_id';
SQL

record_same_intent() {
  psql -v ON_ERROR_STOP=1 -q <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, idempotency_key, request_fingerprint
) values (
  '$organization_id', '$invoice_id', 5000, 'XOF', current_date,
  'mobile_money', auth.uid(), 'a3333333-3333-4333-8333-333333333333', repeat('d',64)
);
SQL
}

if record_same_intent >"$tmp_dir/first.out" 2>&1; then
  echo "accepted" >"$tmp_dir/first.result"
else
  echo "rejected" >"$tmp_dir/first.result"
fi &
first_pid=$!

if record_same_intent >"$tmp_dir/second.out" 2>&1; then
  echo "accepted" >"$tmp_dir/second.result"
else
  echo "rejected" >"$tmp_dir/second.result"
fi &
second_pid=$!

wait "$first_pid" || true
wait "$second_pid" || true

accepted="$(awk '$0 == "accepted" { count++ } END { print count + 0 }' "$tmp_dir"/*.result)"
rejected="$(awk '$0 == "rejected" { count++ } END { print count + 0 }' "$tmp_dir"/*.result)"
if [[ "$accepted" -ne 1 || "$rejected" -ne 1 ]]; then
  echo "Expected one payment insert to win the idempotency race; accepted=$accepted rejected=$rejected." >&2
  cat "$tmp_dir"/*.out >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 <<SQL
select 1 / case when
  (select count(*) = 1
   from public.sales_payments
   where organization_id = '$organization_id'
     and sales_document_id = '$invoice_id'
     and idempotency_key = 'a3333333-3333-4333-8333-333333333333')
  and
  (select count(*) = 1
   from public.payment_receipts
   where sales_document_id = '$invoice_id')
then 1 else 0 end;
SQL

echo "Concurrent manual payment idempotency assertions passed."
