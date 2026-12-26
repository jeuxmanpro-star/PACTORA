\set ON_ERROR_STOP on

-- PI-SPI reconciliation RPCs require the private server proof even for an authenticated manager.
select id as pispi_test_org
from public.organizations where slug = 'pactora-test-org' \gset

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
select set_config('pactora.test.pispi_org', :'pispi_test_org', false);

select 1 / case when has_table_privilege('authenticated', 'public.pispi_invoice_payment_requests', 'SELECT')
  and not has_table_privilege('authenticated', 'public.pispi_invoice_payment_requests', 'INSERT')
  and not has_table_privilege('authenticated', 'public.pispi_invoice_payment_requests', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.pispi_invoice_payment_requests', 'DELETE')
  then 1 else 0 end;

do $test$
begin
  begin
    perform public.register_pispi_invoice_payment_request(
      current_setting('pactora.test.pispi_org')::uuid,
      'PACTORA-UNTRUSTED-TEST',
      'NO-SUCH-INVOICE',
      100,
      '550e8400-e29b-41d4-a716-446655440001',
      '550e8400-e29b-41d4-a716-446655440000'
    );
    raise exception 'PI-SPI request registration unexpectedly succeeded without server proof';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.pispi_invoice_payment_requests (
      organization_id, transaction_id, sales_document_id, requested_amount_minor,
      payer_alias, payee_alias, created_by
    ) values (
      current_setting('pactora.test.pispi_org')::uuid, 'FORGED', gen_random_uuid(), 100,
      '550e8400-e29b-41d4-a716-446655440001',
      '550e8400-e29b-41d4-a716-446655440000', auth.uid()
    );
    raise exception 'Direct PI-SPI reconciliation ledger insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
