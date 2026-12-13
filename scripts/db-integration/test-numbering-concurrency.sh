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
  '\${organization_id}',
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
  (select count(*) = 3
   from public.sales_documents
   where organization_id = '\${organization_id}'
     and document_type = 'quote'
     and document_number like 'DEV-' || extract(year from current_date)::int || '-%')
  and
  (select count(distinct document_number) = 3
   from public.sales_documents
   where organization_id = '\${organization_id}'
     and document_type = 'quote'
     and document_number like 'DEV-' || extract(year from current_date)::int || '-%')
  and
  (select last_issued = 3
   from public.sales_document_sequences
   where organization_id = '\${organization_id}'
     and document_type = 'quote'
     and document_year = extract(year from current_date)::int)
then 1 else 0 end;

select document_number
from public.sales_documents
where organization_id = '\${organization_id}'
  and document_type = 'quote'
  and document_number like 'DEV-' || extract(year from current_date)::int || '-%'
order by document_number;
SQL

echo "Concurrent document-number allocation assertions passed."
