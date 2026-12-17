\set ON_ERROR_STOP on

-- Exercise automatic receipt issuance independently of the broader commercial suite.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select id as receipt_test_org
from public.organizations where slug = 'pactora-test-org' \gset

insert into public.business_contacts (organization_id, kind, display_name, email, created_by)
values (:'receipt_test_org', 'customer', 'Receipt Snapshot Customer', 'payer@example.test', auth.uid())
returning id as receipt_test_contact \gset

select public.create_sales_document_with_lines(
  :'receipt_test_org',
  :'receipt_test_contact',
  'AUTO',
  'invoice',
  'XOF',
  current_date,
  current_date + 14,
  'Receipt integration fixture',
  '[{"description":"Receipt test service","quantity":1,"unit_price_minor":20000,"tax_rate":0}]'::jsonb
) as receipt_test_invoice \gset
select set_config('pactora.test.receipt_invoice', :'receipt_test_invoice', false);
select set_config('pactora.test.org_a', :'receipt_test_org', false);

reset role;
select coalesce((
  select last_issued from public.payment_receipt_sequences
  where organization_id = :'receipt_test_org'
    and receipt_year = extract(year from current_date)::integer
), 0) as receipt_sequence_before \gset
set role authenticated;

update public.sales_documents
set status = 'sent'
where id = :'receipt_test_invoice' and organization_id = :'receipt_test_org';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date, method, reference, recorded_by
) values (
  :'receipt_test_org', :'receipt_test_invoice', 10000, 'XOF',
  current_date, 'mobile_money', 'PAY-RECEIPT-001', auth.uid()
) returning id as receipt_test_payment_one \gset

-- A real payment creates one receipt with a complete, frozen snapshot.
select 1 / case when count(*) = 1
  and min(receipt_number) = 'REC-' || extract(year from current_date)::int || '-' || lpad((:'receipt_sequence_before'::bigint + 1)::text, greatest(5, length((:'receipt_sequence_before'::bigint + 1)::text)), '0')
  and min(amount_minor) = 10000
  and min(currency) = 'XOF'
  and min(payment_reference) = 'PAY-RECEIPT-001'
  and min(document_number) = (
    select document_number from public.sales_documents where id = :'receipt_test_invoice'
  )
  and min(organization_name) = 'PACTORA Test Org Updated'
  and min(payer_name) = 'Receipt Snapshot Customer'
  and min(payer_email) = 'payer@example.test'
  then 1 else 0 end
from public.payment_receipts
where sales_payment_id = :'receipt_test_payment_one';

-- A replay using the same payment primary key must not issue a second receipt.
insert into public.sales_payments (
  id, organization_id, sales_document_id, amount_minor, currency, payment_date, method, recorded_by
) values (
  :'receipt_test_payment_one', :'receipt_test_org', :'receipt_test_invoice',
  10000, 'XOF', current_date, 'mobile_money', auth.uid()
) on conflict (id) do nothing;

select 1 / case when count(*) = 1 then 1 else 0 end
from public.payment_receipts where sales_payment_id = :'receipt_test_payment_one';

-- Contact edits do not rewrite historical receipt snapshots.
update public.business_contacts
set display_name = 'Renamed After Receipt', email = 'new-payer@example.test'
where id = :'receipt_test_contact';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date, method, recorded_by
) values (
  :'receipt_test_org', :'receipt_test_invoice', 10000, 'XOF',
  current_date, 'cash', auth.uid()
) returning id as receipt_test_payment_two \gset

select 1 / case when count(*) = 2
  and count(distinct receipt_number) = 2
  and min(receipt_number) = 'REC-' || extract(year from current_date)::int || '-' || lpad((:'receipt_sequence_before'::bigint + 1)::text, greatest(5, length((:'receipt_sequence_before'::bigint + 1)::text)), '0')
  and max(receipt_number) = 'REC-' || extract(year from current_date)::int || '-' || lpad((:'receipt_sequence_before'::bigint + 2)::text, greatest(5, length((:'receipt_sequence_before'::bigint + 2)::text)), '0')
  and sum(amount_minor) = 20000
  then 1 else 0 end
from public.payment_receipts
where sales_document_id = :'receipt_test_invoice';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.payment_receipts
where sales_payment_id = :'receipt_test_payment_one'
  and payer_name = 'Receipt Snapshot Customer'
  and payer_email = 'payer@example.test';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.payment_receipts
where sales_payment_id = :'receipt_test_payment_two'
  and payer_name = 'Renamed After Receipt'
  and payer_email = 'new-payer@example.test';

-- A failed overpayment creates neither a payment nor a receipt.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, method, recorded_by
    ) values (
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.receipt_invoice')::uuid,
      1, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Overpayment unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

select 1 / case when count(*) = 2 then 1 else 0 end
from public.payment_receipts where sales_document_id = :'receipt_test_invoice';

-- Refunds are a separate cash-outflow event and never rewrite or duplicate receipts.
insert into public.sales_refunds (
  organization_id, sales_document_id, amount_minor, currency, refund_date, method, recorded_by
) values (
  :'receipt_test_org', :'receipt_test_invoice', 5000, 'XOF', current_date, 'cash', auth.uid()
);

select 1 / case when count(*) = 2 and sum(amount_minor) = 20000 then 1 else 0 end
from public.payment_receipts where sales_document_id = :'receipt_test_invoice';

-- Receipt rows cannot be changed or deleted, even by the database owner.
reset role;
do $test$
begin
  begin
    update public.payment_receipts
    set payer_name = 'Forged payer'
    where sales_document_id = current_setting('pactora.test.receipt_invoice')::uuid;
    raise exception 'Receipt update unexpectedly succeeded';
  exception when check_violation then null;
  end;
  begin
    delete from public.payment_receipts
    where sales_document_id = current_setting('pactora.test.receipt_invoice')::uuid;
    raise exception 'Receipt deletion unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

-- Cross-tenant reads are filtered and authenticated clients cannot forge receipts.
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.payment_receipts where organization_id = :'receipt_test_org';

do $test$
begin
  begin
    insert into public.payment_receipts (
      organization_id, sales_payment_id, sales_document_id, receipt_number,
      receipt_year, issue_date, amount_minor, currency, payment_method,
      document_number, organization_name, payer_name, recorded_by, payment_recorded_at
    ) values (
      current_setting('pactora.test.org_a')::uuid,
      gen_random_uuid(), gen_random_uuid(), 'REC-2099-99999',
      2099, current_date, 1, 'XOF', 'cash',
      'FAC-FORGED', 'Forged Org', 'Forged Payer', auth.uid(), now()
    );
    raise exception 'Authenticated user unexpectedly forged a receipt';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
select 1 / case when count(*) = 2 then 1 else 0 end
from public.audit_logs
where action = 'payment_receipt.issued'
  and entity_type = 'payment_receipt'
  and entity_id in (select id from public.payment_receipts where sales_document_id = :'receipt_test_invoice');
