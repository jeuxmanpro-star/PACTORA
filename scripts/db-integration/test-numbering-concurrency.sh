#!/usr/bin/env bash
set -euo pipefail

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

organization_id="$(psql -v ON_ERROR_STOP=1 -Atqc "select id from public.organizations where slug = 'pactora-test-org'")"
if [[ -z "$organization_id" ]]; then
  echo "Concurrency test organization was not found." >&2
  exit 1
fi

create_quote() {
  local output_file="$1"
  psql -v ON_ERROR_STOP=1 -Atq >"$output_file" <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.create_sales_document_with_lines(
  '$organization_id',
  null,
  'AUTO',
  'quote',
  'XOF',
  current_date,
  null,
  null,
  '[{"description":"Concurrent allocation probe","quantity":1,"unit_price_minor":100,"tax_rate":0}]'::jsonb
);
SQL
}

create_quote "$tmp_dir/first.out" &
first_pid=$!
create_quote "$tmp_dir/second.out" &
second_pid=$!

wait "$first_pid"
wait "$second_pid"

psql -v ON_ERROR_STOP=1 <<SQL
select 1 / case when
  (select count(*) = 4
   from public.sales_documents
   where organization_id = '$organization_id'
     and document_type = 'quote'
     and document_number like 'DEV-' || extract(year from current_date)::int || '-%')
  and
  (select count(distinct document_number) = 4
   from public.sales_documents
   where organization_id = '$organization_id'
     and document_type = 'quote'
     and document_number like 'DEV-' || extract(year from current_date)::int || '-%')
  and
  (select last_issued = 4
   from public.sales_document_sequences
   where organization_id = '$organization_id'
     and document_type = 'quote'
     and document_year = extract(year from current_date)::int)
then 1 else 0 end;

select document_number
from public.sales_documents
where organization_id = '$organization_id'
  and document_type = 'quote'
  and document_number like 'DEV-' || extract(year from current_date)::int || '-%'
order by document_number;
SQL

echo "Concurrent document-number allocation assertions passed."


# Refund concurrency: two individually valid requests may not collectively
# exceed the cash received. Both sessions contend on the same invoice row.
invoice_id="$(psql -v ON_ERROR_STOP=1 -Atqc "select id from public.sales_documents where organization_id = '$organization_id' and document_number = 'FAC-' || extract(year from current_date)::int || '-00001'")"
if [[ -z "$invoice_id" ]]; then
  echo "Refund concurrency invoice fixture was not found." >&2
  exit 1
fi

create_refund() {
  psql -v ON_ERROR_STOP=1 -Atq <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
insert into public.sales_refunds (
  organization_id, sales_document_id, amount_minor, currency,
  refund_date, method, recorded_by
) values (
  '$organization_id', '$invoice_id', 14000, 'XOF',
  current_date, 'mobile_money', auth.uid()
);
SQL
}

if create_refund >"$tmp_dir/refund-first.out" 2>&1; then
  echo "accepted" >"$tmp_dir/refund-first.result"
else
  echo "rejected" >"$tmp_dir/refund-first.result"
fi &
refund_first_pid=$!

if create_refund >"$tmp_dir/refund-second.out" 2>&1; then
  echo "accepted" >"$tmp_dir/refund-second.result"
else
  echo "rejected" >"$tmp_dir/refund-second.result"
fi &
refund_second_pid=$!

wait "$refund_first_pid"
wait "$refund_second_pid"

accepted_refunds="$(awk '$0 == "accepted" { count++ } END { print count + 0 }' "$tmp_dir"/refund-*.result)"
if [[ "$accepted_refunds" -ne 1 ]]; then
  echo "Expected exactly one concurrent refund to be accepted; got $accepted_refunds." >&2
  cat "$tmp_dir"/refund-*.out >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 <<SQL
select 1 / case when
  (select count(*) = 2 and sum(amount_minor) = 18000
   from public.sales_refunds where sales_document_id = '$invoice_id')
then 1 else 0 end;
SQL

echo "Concurrent refund cap assertions passed."

# Payment concurrency: two independent sessions cannot collectively collect
# more than the invoice total. Each 20,000 XOF attempt is valid alone against
# the 30,000 XOF invoice; only one may commit.
payment_invoice_id="$(psql -v ON_ERROR_STOP=1 -Atq <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
select public.create_sales_document_with_lines(
  '$organization_id',
  null,
  'AUTO',
  'invoice',
  'XOF',
  current_date,
  null,
  'Concurrent payment race fixture',
  '[{"description":"Concurrent payment test","quantity":1,"unit_price_minor":30000,"tax_rate":0}]'::jsonb
);
SQL
)"
if [[ -z "$payment_invoice_id" ]]; then
  echo "Concurrent payment invoice fixture could not be created." >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 -q <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
update public.sales_documents set status = 'sent'
where id = '$payment_invoice_id' and organization_id = '$organization_id';
SQL

create_payment() {
  psql -v ON_ERROR_STOP=1 -Atq <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false) as claim_sub \\gset
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false) as claims \\gset
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  '$organization_id', '$payment_invoice_id', 20000, 'XOF',
  current_date, 'mobile_money', auth.uid()
);
SQL
}

if create_payment >"$tmp_dir/payment-first.out" 2>&1; then
  echo "accepted" >"$tmp_dir/payment-first.result"
else
  echo "rejected" >"$tmp_dir/payment-first.result"
fi &
payment_first_pid=$!

if create_payment >"$tmp_dir/payment-second.out" 2>&1; then
  echo "accepted" >"$tmp_dir/payment-second.result"
else
  echo "rejected" >"$tmp_dir/payment-second.result"
fi &
payment_second_pid=$!

wait "$payment_first_pid"
wait "$payment_second_pid"

accepted_payments="$(awk '$0 == "accepted" { count++ } END { print count + 0 }' "$tmp_dir"/payment-*.result)"
if [[ "$accepted_payments" -ne 1 ]]; then
  echo "Expected exactly one concurrent payment to be accepted; got $accepted_payments." >&2
  cat "$tmp_dir"/payment-*.out >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 <<SQL
select 1 / case when
  (select count(*) = 1 and sum(amount_minor) = 20000
   from public.sales_payments where sales_document_id = '$payment_invoice_id')
  and
  (select status = 'partially_paid'
   from public.sales_documents where id = '$payment_invoice_id')
then 1 else 0 end;
SQL

echo "Concurrent payment cap assertions passed."

