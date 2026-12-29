\set ON_ERROR_STOP on
select id as org_a from public.organizations where slug = 'pactora-test-org' \gset

-- Create one real sales document through the normal tenant-authorized RPC.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
select public.create_sales_document_with_lines(
  :'org_a', null, 'DASHBOARD-ACTIVITY-AGGREGATE-001', 'quote', 'XOF',
  current_date, null, null,
  '[{"description":"Dashboard aggregate test","quantity":1,"unit_price_minor":100,"tax_rate":0}]'::jsonb
);

select count(*) as directly_visible_documents, min(created_at) as earliest_created_at, max(created_at) as latest_created_at
from public.sales_documents where organization_id = :'org_a';
select * from public.get_organization_monthly_document_activity(
  :'org_a',
  (date_trunc('month', current_date)::date - interval '5 months')::date,
  (date_trunc('month', current_date)::date + interval '1 month')::date
) order by month_start;

-- The owner sees exactly six month buckets and the one document created above.
select 1 / case when count(*) = 6 and sum(document_count) = 1 then 1 else 0 end
from public.get_organization_monthly_document_activity(
  :'org_a',
  (date_trunc('month', current_date)::date - interval '5 months')::date,
  (date_trunc('month', current_date)::date + interval '1 month')::date
);

-- Arbitrary callers cannot turn this dashboard helper into an unbounded historical scan.
select 1 / case when count(*) = 0 then 1 else 0 end
from public.get_organization_monthly_document_activity(:'org_a', date '2000-01-01', date '2026-01-01');

-- An authenticated outsider can execute the invoker RPC but RLS hides tenant rows.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test","role":"authenticated"}', false);
select 1 / case when count(*) = 6 and sum(document_count) = 0 then 1 else 0 end
from public.get_organization_monthly_document_activity(
  :'org_a',
  (date_trunc('month', current_date)::date - interval '5 months')::date,
  (date_trunc('month', current_date)::date + interval '1 month')::date
);

reset role;
select 1 / case when
  has_function_privilege('authenticated', 'public.get_organization_monthly_document_activity(uuid,date,date)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('anon', 'public.get_organization_monthly_document_activity(uuid,date,date)'::regprocedure, 'EXECUTE')
  and not (select prosecdef from pg_catalog.pg_proc where oid = 'public.get_organization_monthly_document_activity(uuid,date,date)'::regprocedure)
  then 1 else 0 end;
