\\set ON_ERROR_STOP on

-- Manual payment idempotency: one key maps to one immutable payment + receipt.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select id as idem_test_org from public.organizations where slug = 'pactora-test-org' \\gset
select set_config('pactora.test.idem_org', :'idem_test_org', false);
select public.create_sales_document_with_lines(
  :'idem_test_org', null, 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Manual payment idempotency fixture',
  '[{"description":"Idempotency test service","quantity":1,"unit_price_minor":20000,"tax_rate":0}]'::jsonb
) as idem_test_invoice \\gset
select set_config('pactora.test.idem_invoice', :'idem_test_invoice', false);
update public.sales_documents set status = 'sent'
where id = :'idem_test_invoice' and organization_id = :'idem_test_org';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, idempotency_key, request_fingerprint
) values (
  :'idem_test_org', :'idem_test_invoice', 5000, 'XOF', current_date,
  'mobile_money', auth.uid(), 'a1111111-1111-4111-8111-111111111111', repeat('a',64)
) returning id as idem_test_payment \\gset

-- Same key + same payload: the unique index makes a retry a no-op.
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, idempotency_key, request_fingerprint
) values (
  :'idem_test_org', :'idem_test_invoice', 5000, 'XOF', current_date,
  'mobile_money', auth.uid(), 'a1111111-1111-4111-8111-111111111111', repeat('a',64)
) on conflict (organization_id, idempotency_key)
  where idempotency_key is not null do nothing;

select 1 / case when count(*) = 1 then 1 else 0 end
from public.sales_payments
where organization_id = :'idem_test_org'
  and idempotency_key = 'a1111111-1111-4111-8111-111111111111';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.payment_receipts where sales_payment_id = :'idem_test_payment';

-- Same key with a different payload is rejected, never treated as a second payment.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, payment_date,
      method, recorded_by, idempotency_key, request_fingerprint
    ) values (
      current_setting('pactora.test.idem_org')::uuid,
      current_setting('pactora.test.idem_invoice')::uuid, 6000, 'XOF', current_date,
      'mobile_money', auth.uid(), 'a1111111-1111-4111-8111-111111111111', repeat('b',64)
    );
    raise exception 'Reusing an idempotency key unexpectedly created another payment';
  exception when unique_violation then null;
  end;
end;
$test$;

-- Same amount with a new key is a legitimate second payment.
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, idempotency_key, request_fingerprint
) values (
  :'idem_test_org', :'idem_test_invoice', 5000, 'XOF', current_date,
  'mobile_money', auth.uid(), 'a2222222-2222-4222-8222-222222222222', repeat('c',64)
);

select 1 / case when
  (select count(*) = 2 and sum(amount_minor) = 10000
   from public.sales_payments where sales_document_id = :'idem_test_invoice')
  and
  (select count(*) = 2 and count(distinct sales_payment_id) = 2
   from public.payment_receipts where sales_document_id = :'idem_test_invoice')
then 1 else 0 end;

reset role;
