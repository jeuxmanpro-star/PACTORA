#!/usr/bin/env bash
set -euo pipefail

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

organization_id="$(psql -v ON_ERROR_STOP=1 -Atqc "select id from public.organizations where slug = 'pactora-test-org'")"
if [[ -z "$organization_id" ]]; then
  echo "Receipt concurrency organization was not found." >&2
  exit 1
fi

baseline_sequence="$(psql -v ON_ERROR_STOP=1 -Atqc "select coalesce(last_issued, 0) from public.payment_receipt_sequences where organization_id = '$organization_id' and receipt_year = extract(year from current_date)::int")"
baseline_sequence="${baseline_sequence:-0}"

create_invoice() {
  psql -v ON_ERROR_STOP=1 -Atq <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
select public.create_sales_document_with_lines(
  '$organization_id', null, 'AUTO', 'invoice', 'XOF',
  current_date, null, 'Receipt sequence concurrency fixture',
  '[{"description":"Concurrent receipt","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
);
SQL
}

invoice_one="$(create_invoice)"
invoice_two="$(create_invoice)"
if [[ -z "$invoice_one" || -z "$invoice_two" || "$invoice_one" == "$invoice_two" ]]; then
  echo "Could not create two independent receipt concurrency invoices." >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 -q <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
update public.sales_documents set status = 'sent'
where organization_id = '$organization_id' and id in ('$invoice_one', '$invoice_two');
SQL

create_payment() {
  local invoice_id="$1"
  psql -v ON_ERROR_STOP=1 -Atq <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date, method, recorded_by
) values (
  '$organization_id', '$invoice_id', 1000, 'XOF', current_date, 'mobile_money', auth.uid()
);
SQL
}

if create_payment "$invoice_one" >"$tmp_dir/first.out" 2>&1; then
  echo "accepted" >"$tmp_dir/first.result"
else
  echo "rejected" >"$tmp_dir/first.result"
fi &
first_pid=$!

if create_payment "$invoice_two" >"$tmp_dir/second.out" 2>&1; then
  echo "accepted" >"$tmp_dir/second.result"
else
  echo "rejected" >"$tmp_dir/second.result"
fi &
second_pid=$!

wait "$first_pid"
wait "$second_pid"

accepted="$(awk '$0 == "accepted" { count++ } END { print count + 0 }' "$tmp_dir"/*.result)"
if [[ "$accepted" -ne 2 ]]; then
  echo "Expected both independent payments to commit; got $accepted." >&2
  cat "$tmp_dir"/*.out >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 <<SQL
select 1 / case when
  (select count(*) = 2
     and count(distinct receipt_number) = 2
     and count(distinct sales_payment_id) = 2
   from public.payment_receipts
   where sales_document_id in ('$invoice_one', '$invoice_two'))
  and
  (select last_issued = $((baseline_sequence + 2))
   from public.payment_receipt_sequences
   where organization_id = '$organization_id'
     and receipt_year = extract(year from current_date)::int)
then 1 else 0 end;
SQL

echo "Concurrent payment-receipt numbering assertions passed."
