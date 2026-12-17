-- Bank reconciliation is an evidence-only workflow: tenant isolation, controlled writes,
-- immutable imported lines, exact movement matching and audited lifecycle transitions.
\echo 'Running bank reconciliation security and lifecycle assertions'

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);

-- The historical bank account and its attributed 600 XOF receipt were prepared earlier.
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.org_b', :'org_b', false);
select set_config('pactora.test.cash_account', :'cash_account_historical_id', false);

select public.create_bank_reconciliation_session(
  :'org_a', :'cash_account_historical_id', current_date, current_date,
  0, 600, 'bank-statement.csv', repeat('a', 64)
) as reconciliation_session_id \gset
select set_config('pactora.test.reconciliation_session', :'reconciliation_session_id', false);

select public.import_bank_statement_lines(
  :'org_a',
  :'reconciliation_session_id',
  jsonb_build_array(jsonb_build_object(
    'date', current_date::text,
    'amount_minor', '600',
    'description', 'Bank receipt test',
    'reference', 'BANK-TEST-001'
  ))
);
select 1 / case when count(*) = 1
  and min(amount_minor) = 600
  and min(transaction_date) = current_date
  then 1 else 0 end
from public.bank_statement_lines where session_id = :'reconciliation_session_id';

-- The same import cannot be replayed into the same session.
do $test$
begin
  begin
    perform public.import_bank_statement_lines(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.reconciliation_session')::uuid,
      jsonb_build_array(jsonb_build_object(
        'date', current_date::text, 'amount_minor', '600',
        'description', 'Replay', 'reference', 'BANK-TEST-001'
      ))
    );
    raise exception 'Duplicate bank statement line import unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

-- A reconciliation cannot be finalized until every statement line is matched.
do $test$
begin
  begin
    perform public.finalize_bank_reconciliation(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.reconciliation_session')::uuid
    );
    raise exception 'An unmatched reconciliation unexpectedly finalized';
  exception when check_violation then null;
  end;
end;
$test$;

select public.match_bank_statement_line(
  :'org_a',
  :'reconciliation_session_id',
  (select id from public.bank_statement_lines where session_id = :'reconciliation_session_id'),
  'sales_payment',
  (select id from public.sales_payments where sales_document_id = :'historical_invoice_id')
);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.bank_statement_matches where session_id = :'reconciliation_session_id';

select public.finalize_bank_reconciliation(:'org_a', :'reconciliation_session_id');
select 1 / case when count(*) = 1
  and bool_and(status = 'finalized')
  and bool_and(finalized_by = '10000000-0000-4000-8000-000000000001'::uuid)
  then 1 else 0 end
from public.bank_reconciliation_sessions where id = :'reconciliation_session_id';

-- A finalized match is immutable through the lifecycle RPC.
do $test$
begin
  begin
    perform public.unmatch_bank_statement_line(
      current_setting('pactora.test.org_a')::uuid,
      (select id from public.bank_statement_matches
       where session_id = current_setting('pactora.test.reconciliation_session')::uuid)
    );
    raise exception 'A finalized bank match was unexpectedly removed';
  exception when check_violation then null;
  end;
end;
$test$;

-- The same source file cannot be imported twice while the first session is active.
do $test$
begin
  begin
    perform public.create_bank_reconciliation_session(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.cash_account')::uuid,
      current_date, current_date, 0, 600,
      'bank-statement-copy.csv', repeat('a', 64)
    );
    raise exception 'Duplicate active bank statement file unexpectedly succeeded';
  exception when unique_violation then null;
  end;
end;
$test$;

-- A regular member cannot read or create manager-only reconciliation records.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.bank_reconciliation_sessions where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.bank_statement_lines where organization_id = :'org_a';
do $test$
begin
  begin
    perform public.create_bank_reconciliation_session(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.cash_account')::uuid,
      current_date, current_date, 0, 0,
      'member-probe.csv', repeat('c', 64)
    );
    raise exception 'A regular member unexpectedly created a bank reconciliation';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A manager cannot request a reconciliation in another tenant.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
do $test$
begin
  begin
    perform public.create_bank_reconciliation_session(
      current_setting('pactora.test.org_b')::uuid,
      current_setting('pactora.test.cash_account')::uuid,
      current_date, current_date, 0, 0,
      'cross-tenant-probe.csv', repeat('d', 64)
    );
    raise exception 'A manager unexpectedly created a reconciliation in another tenant';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Imported evidence cannot be edited or deleted directly, even by a manager.
do $test$
begin
  begin
    update public.bank_statement_lines set description = 'tampered'
    where session_id = current_setting('pactora.test.reconciliation_session')::uuid;
    raise exception 'Imported bank statement evidence unexpectedly changed';
  exception when insufficient_privilege or check_violation then null;
  end;
  begin
    delete from public.bank_statement_lines
    where session_id = current_setting('pactora.test.reconciliation_session')::uuid;
    raise exception 'Imported bank statement evidence unexpectedly deleted';
  exception when insufficient_privilege or check_violation then null;
  end;
end;
$test$;

-- A voided import releases its checksum for a corrected re-import, without deleting history.
select public.create_bank_reconciliation_session(
  :'org_a', :'cash_account_historical_id', current_date, current_date,
  0, 0, 'corrected-statement.csv', repeat('b', 64)
) as voided_session_id \gset
select public.void_bank_reconciliation(:'org_a', :'voided_session_id', 'Correction du relevé source');
select 1 / case when count(*) = 1
  and bool_and(status = 'voided')
  and bool_and(void_reason = 'Correction du relevé source')
  then 1 else 0 end
from public.bank_reconciliation_sessions where id = :'voided_session_id';

select public.create_bank_reconciliation_session(
  :'org_a', :'cash_account_historical_id', current_date, current_date,
  0, 0, 'corrected-statement-reimport.csv', repeat('b', 64)
) as replacement_session_id \gset
select public.void_bank_reconciliation(:'org_a', :'replacement_session_id', 'Remplacement après annulation');

reset role;
