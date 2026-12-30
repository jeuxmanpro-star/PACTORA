\set ON_ERROR_STOP on

-- End-to-end accounting vertical slice tests on an isolated organization.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);

select public.create_organization('Accounting Cycle Org', 'accounting-cycle-org-' || substr(gen_random_uuid()::text,1,8)) as acc_org \gset
select set_config('pactora.test.acct_org', :'acc_org', false);
select public.install_syscohada_chart(:'acc_org') as acc_chart_count \gset
select 1 / case when :'acc_chart_count'::integer >= 60 then 1 else 0 end;

select id as acc_41 from public.accounting_accounts where organization_id=:'acc_org' and account_code='41' \gset
select id as acc_44 from public.accounting_accounts where organization_id=:'acc_org' and account_code='44' \gset
select id as acc_52 from public.accounting_accounts where organization_id=:'acc_org' and account_code='52' \gset
select id as acc_53 from public.accounting_accounts where organization_id=:'acc_org' and account_code='53' \gset
select id as acc_55 from public.accounting_accounts where organization_id=:'acc_org' and account_code='55' \gset
select id as acc_57 from public.accounting_accounts where organization_id=:'acc_org' and account_code='57' \gset
select id as acc_58 from public.accounting_accounts where organization_id=:'acc_org' and account_code='58' \gset
select id as acc_70 from public.accounting_accounts where organization_id=:'acc_org' and account_code='70' \gset

select public.set_accounting_account_mapping(:'acc_org','customer_receivable',:'acc_41');
select public.set_accounting_account_mapping(:'acc_org','sales_revenue',:'acc_70');
select public.set_accounting_account_mapping(:'acc_org','output_tax',:'acc_44');
select public.set_accounting_account_mapping(:'acc_org','cash',:'acc_57');
select public.set_accounting_account_mapping(:'acc_org','bank',:'acc_52');
select public.set_accounting_account_mapping(:'acc_org','mobile_money',:'acc_55');
select public.set_accounting_account_mapping(:'acc_org','card_clearing',:'acc_52');
select public.set_accounting_account_mapping(:'acc_org','cheque_clearing',:'acc_58');
select public.set_accounting_account_mapping(:'acc_org','other_treasury',:'acc_53');

-- Journal idempotency: a retry returns the original journal, while a changed payload is rejected.
select set_config('pactora.test.acc_58', :'acc_58', false);
select set_config('pactora.test.acc_70', :'acc_70', false);
select public.post_accounting_journal(
  :'acc_org',current_date,'XOF','Test de rejeu idempotent',
  jsonb_build_array(
    jsonb_build_object('account_id',:'acc_58'::uuid,'side','debit','amount_minor',777,'memo','Rejeu'),
    jsonb_build_object('account_id',:'acc_70'::uuid,'side','credit','amount_minor',777,'memo','Rejeu')
  ),
  'accounting-idempotency-replay-0001','manual',null
) as acct_idempotent_journal \gset
select public.post_accounting_journal(
  :'acc_org',current_date,'XOF','Test de rejeu idempotent',
  jsonb_build_array(
    jsonb_build_object('account_id',:'acc_58'::uuid,'side','debit','amount_minor',777,'memo','Rejeu'),
    jsonb_build_object('account_id',:'acc_70'::uuid,'side','credit','amount_minor',777,'memo','Rejeu')
  ),
  'accounting-idempotency-replay-0001','manual',null
) as acct_idempotent_replay \gset
select 1 / case when :'acct_idempotent_journal' = :'acct_idempotent_replay'
  and (select count(*)=1 from public.accounting_journals
    where organization_id=:'acc_org' and idempotency_key='accounting-idempotency-replay-0001')
  and (select count(*)=2 from public.accounting_journal_lines
    where journal_id=:'acct_idempotent_journal'::uuid)
  then 1 else 0 end;

do $test$
begin
  begin
    perform public.post_accounting_journal(
      current_setting('pactora.test.acct_org')::uuid,current_date,'XOF','Test de rejeu idempotent',
      jsonb_build_array(
        jsonb_build_object('account_id',current_setting('pactora.test.acc_58')::uuid,'side','debit','amount_minor',778,'memo','Rejeu modifié'),
        jsonb_build_object('account_id',current_setting('pactora.test.acc_70')::uuid,'side','credit','amount_minor',778,'memo','Rejeu modifié')
      ),
      'accounting-idempotency-replay-0001','manual',null
    );
    raise exception 'A reused idempotency key accepted a changed payload';
  exception when unique_violation then null;
  end;
end;
$test$;
select 1 / case when (select count(*)=1 from public.accounting_journals
  where organization_id=:'acc_org' and idempotency_key='accounting-idempotency-replay-0001')
  then 1 else 0 end;


-- Invoice: 10 000 + 18 % = 11 800.
select public.create_sales_document_with_lines(
  :'acc_org',null,'FAC-GL-'||substr(gen_random_uuid()::text,1,6),'invoice','XOF',
  current_date,current_date+30,'Cycle complet comptable',
  jsonb_build_array(jsonb_build_object('description','Prestation','quantity',1,'unit_price_minor',10000,'tax_rate',18))
) as acc_invoice \gset
update public.sales_documents set status='sent' where id=:'acc_invoice' and organization_id=:'acc_org';

insert into public.sales_payments(organization_id,sales_document_id,amount_minor,currency,payment_date,method,recorded_by)
values(:'acc_org',:'acc_invoice',5000,'XOF',current_date,'bank_transfer',auth.uid())
returning id as acc_payment \gset

-- Credit note: 2 000 + 18 % = 2 360, issued and posted automatically.
select public.create_credit_note_from_invoice(
  :'acc_org',:'acc_invoice',current_date,'Remise partielle',
  jsonb_build_array(jsonb_build_object('description','Remise','quantity',1,'unit_price_minor',2000,'tax_rate',18))
) as acc_credit_note \gset
update public.sales_documents set status='sent' where id=:'acc_credit_note' and organization_id=:'acc_org';

select 1 / case when exists(
  select 1 from public.accounting_source_postings p
  join public.accounting_journals j on j.id=p.journal_id and j.status='posted'
  where p.organization_id=:'acc_org' and p.source_type='sales_credit_note'
    and p.source_id=:'acc_credit_note'::uuid and p.status='posted' and j.currency='XOF'
    and (select count(*) from public.accounting_journal_lines l where l.journal_id=j.id and l.side='debit')=2
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=:'acc_70'::uuid and l.side='debit' and l.amount_minor=2000)
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=:'acc_44'::uuid and l.side='debit' and l.amount_minor=360)
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=:'acc_41'::uuid and l.side='credit' and l.amount_minor=2360)
) then 1 else 0 end;

-- Refund linked to the credit note: debits receivable, credits cash.
insert into public.sales_refunds(organization_id,sales_document_id,credit_note_id,amount_minor,currency,refund_date,method,recorded_by)
values(:'acc_org',:'acc_invoice',:'acc_credit_note',1000,'XOF',current_date,'cash',auth.uid())
returning id as acc_refund \gset

select 1 / case when exists(
  select 1 from public.accounting_source_postings p
  join public.accounting_journals j on j.id=p.journal_id and j.status='posted'
  where p.organization_id=:'acc_org' and p.source_type='sales_refund'
    and p.source_id=:'acc_refund'::uuid and p.status='posted'
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=:'acc_41'::uuid and l.side='debit' and l.amount_minor=1000)
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=:'acc_57'::uuid and l.side='credit' and l.amount_minor=1000)
) then 1 else 0 end;

-- Ledger receivable balance must equal commercial outstanding: (11800-2360) - (5000-1000) = 5440.
select 1 / case when (
  select net_balance_minor from public.accounting_trial_balance
  where organization_id=:'acc_org' and account_id=:'acc_41'::uuid and currency='XOF'
)=5440 then 1 else 0 end;
select 1 / case when (
  select net_balance_minor from public.accounting_trial_balance
  where organization_id=:'acc_org' and account_id=:'acc_52'::uuid and currency='XOF'
)=5000 then 1 else 0 end;
select 1 / case when (
  select net_balance_minor from public.accounting_trial_balance
  where organization_id=:'acc_org' and account_id=:'acc_57'::uuid and currency='XOF'
)=-1000 then 1 else 0 end;

-- Cheque and other payment methods map to explicit treasury mappings instead of getting stuck.
insert into public.sales_payments(organization_id,sales_document_id,amount_minor,currency,payment_date,method,recorded_by)
values(:'acc_org',:'acc_invoice',100,'XOF',current_date,'cheque',auth.uid());
select 1 / case when exists(
  select 1 from public.accounting_source_postings p
  join public.accounting_journals j on j.id=p.journal_id and j.status='posted'
  where p.organization_id=:'acc_org' and p.source_type='sales_payment' and p.status='posted'
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=:'acc_58'::uuid and l.side='debit' and l.amount_minor=100)
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=:'acc_41'::uuid and l.side='credit' and l.amount_minor=100)
) then 1 else 0 end;

-- Foreign currency activity is kept in separate trial-balance rows per currency.
select public.create_sales_document_with_lines(
  :'acc_org',null,'FAC-EUR-'||substr(gen_random_uuid()::text,1,6),'invoice','EUR',
  current_date,current_date+30,'Facture en euros',
  jsonb_build_array(jsonb_build_object('description','Prestation EUR','quantity',1,'unit_price_minor',10000,'tax_rate',0))
) as acc_eur_invoice \gset
update public.sales_documents set status='sent' where id=:'acc_eur_invoice' and organization_id=:'acc_org';
-- The 100 XOF cheque reduced XOF receivable from 5 440 to 5 340; EUR must not alter it.
select 1 / case when (
  select net_balance_minor from public.accounting_trial_balance
  where organization_id=:'acc_org' and account_id=:'acc_41'::uuid and currency='XOF'
)=5340 then 1 else 0 end;
select 1 / case when (
  select net_balance_minor from public.accounting_trial_balance
  where organization_id=:'acc_org' and account_id=:'acc_41'::uuid and currency='EUR'
)=10000 then 1 else 0 end;

-- A posted invoice cannot be voided behind the ledger's back; use credit notes instead.
select set_config('pactora.test.acct_invoice', :'acc_invoice', false);
do $test$
begin
  begin
    update public.sales_documents set status='void'
    where id=current_setting('pactora.test.acct_invoice',true)::uuid and organization_id=current_setting('pactora.test.acct_org')::uuid;
    raise exception 'Posted invoice was voided without credit note';
  exception when check_violation then null;
  end;
end;
$test$;
select 1 / case when (select status from public.sales_documents where id=:'acc_invoice'::uuid)<>'void' then 1 else 0 end;

-- Draft invoice without posted ledger journal can still be voided.
select public.create_sales_document_with_lines(
  :'acc_org',null,'FAC-DRAFT-'||substr(gen_random_uuid()::text,1,6),'invoice','XOF',
  current_date,current_date+30,'Brouillon annulable',
  jsonb_build_array(jsonb_build_object('description','Brouillon','quantity',1,'unit_price_minor',1000,'tax_rate',0))
) as acc_draft_invoice \gset
update public.sales_documents set status='void' where id=:'acc_draft_invoice' and organization_id=:'acc_org';

-- Reversal truncates long memos and never duplicates when retried.
select public.post_accounting_journal(
  :'acc_org',current_date,'XOF','Écriture mémo long pour contre-passation',
  jsonb_build_array(
    jsonb_build_object('account_id',:'acc_58'::uuid,'side','debit','amount_minor',777,'memo',repeat('x',500)),
    jsonb_build_object('account_id',:'acc_70'::uuid,'side','credit','amount_minor',777,'memo',repeat('y',500))
  ),
  'long-memo-reversal-0001',null,null
) as long_memo_journal \gset
select public.reverse_accounting_journal(:'acc_org',:'long_memo_journal',current_date,'Correction longue mémo') as long_memo_reversal \gset
select 1 / case when (
  select bool_and(char_length(coalesce(memo,''))<=500) from public.accounting_journal_lines
  where journal_id=:'long_memo_reversal'::uuid
) then 1 else 0 end;

-- Custom account creation RPC remains manager-gated and tenant-scoped.
select public.create_accounting_account(:'acc_org','571900','Mobile Money personnalisé',5::smallint,'asset','debit',null,true) as custom_acc_id \gset
select 1 / case when exists(
  select 1 from public.accounting_accounts where id=:'custom_acc_id'::uuid and organization_id=:'acc_org' and account_code='571900'
) then 1 else 0 end;

-- A manager cannot map another organization's account id into this organization's mappings.
select id as other_org_41 from public.accounting_accounts
where organization_id=(select id from public.organizations where slug='pactora-test-org') and account_code='41' \gset
select set_config('pactora.test.other_41', :'other_org_41', false);
do $test$
begin
  begin
    perform public.set_accounting_account_mapping(current_setting('pactora.test.acct_org')::uuid,'customer_receivable',current_setting('pactora.test.other_41')::uuid);
    raise exception 'Cross-organization account mapping was accepted';
  exception when check_violation then null;
  end;
end;
$test$;

-- A non-manager member of the reference org cannot reverse a journal or create an account there.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select id as acct_other_org from public.organizations where slug='pactora-test-org' \gset
select set_config('pactora.test.acct_other_org', :'acct_other_org', false);
select public.install_syscohada_chart(current_setting('pactora.test.acct_other_org')::uuid);
select id as org_a_57 from public.accounting_accounts where organization_id=current_setting('pactora.test.acct_other_org')::uuid and account_code='57' \gset
select id as org_a_70 from public.accounting_accounts where organization_id=current_setting('pactora.test.acct_other_org')::uuid and account_code='70' \gset
select public.post_accounting_journal(
  current_setting('pactora.test.acct_other_org')::uuid,current_date,'XOF','Journal à protéger en contre-passation',
  jsonb_build_array(
    jsonb_build_object('account_id',:'org_a_57','side','debit','amount_minor',321),
    jsonb_build_object('account_id',:'org_a_70','side','credit','amount_minor',321)
  ),'protect-reversal-non-manager-1','manual',null
) as protected_journal \gset
select set_config('pactora.test.protected_journal', :'protected_journal', false);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}',false);
do $test$
begin
  begin
    perform public.reverse_accounting_journal(current_setting('pactora.test.acct_other_org')::uuid,current_setting('pactora.test.protected_journal')::uuid,current_date,'Tentative refusée');
    raise exception 'Non-manager reversed a journal';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_accounting_account(current_setting('pactora.test.acct_other_org')::uuid,'599999','Compte non autorisé',5::smallint,'asset','debit',null,true);
    raise exception 'Non-manager created an account';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Outsider cannot read source postings or trial balances of this organization.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
select 1 / case when (
  select count(*)=0 from public.accounting_source_postings
  where organization_id=current_setting('pactora.test.acct_org')::uuid
) then 1 else 0 end;
select 1 / case when (
  select count(*)=0 from public.accounting_trial_balance
  where organization_id=current_setting('pactora.test.acct_org')::uuid
) then 1 else 0 end;
reset role;


-- Exposed accounting views must execute as the caller so base-table RLS is enforced.
select 1 / case when exists (
  select 1 from pg_class c
  where c.oid='public.accounting_trial_balance'::regclass
    and coalesce(array_to_string(c.reloptions,','),'') like '%security_invoker=true%'
) then 1 else 0 end;
select 1 / case when exists (
  select 1 from pg_class c
  where c.oid='public.accounting_general_ledger'::regclass
    and coalesce(array_to_string(c.reloptions,','),'') like '%security_invoker=true%'
) then 1 else 0 end;


-- Supplier expenses: four-eyes approval, immutable posting and outgoing payment.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select id as acc_40 from public.accounting_accounts where organization_id=current_setting('pactora.test.acct_org')::uuid and account_code='40' \gset
select id as acc_60 from public.accounting_accounts where organization_id=current_setting('pactora.test.acct_org')::uuid and account_code='60' \gset
select set_config('pactora.test.acc_40', :'acc_40', false);
select set_config('pactora.test.acc_60', :'acc_60', false);
select set_config('pactora.test.acc_52', :'acc_52', false);
select public.set_accounting_account_mapping(current_setting('pactora.test.acct_org')::uuid,'supplier_payable',:'acc_40');
select public.set_accounting_account_mapping(current_setting('pactora.test.acct_org')::uuid,'expense_cost',:'acc_60');

select public.create_expense_with_lines(
  current_setting('pactora.test.acct_org')::uuid,null,'supplies','Fournitures de bureau',
  current_date,current_date+15,'XOF','Achat test comptable',
  jsonb_build_array(jsonb_build_object('description','Papeterie','quantity',1,'unit_price_minor',10000,'tax_rate',18))
) as acc_expense \gset
select set_config('pactora.test.acc_expense', :'acc_expense', false);

reset role;
insert into public.organization_memberships(organization_id,user_id,role,status,invited_by)
values(
  current_setting('pactora.test.acct_org')::uuid,
  '20000000-0000-4000-8000-000000000002',
  'manager','active','10000000-0000-4000-8000-000000000001'
)
on conflict(organization_id,user_id) do update set role='manager',status='active';

set role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"manager@example.test"}',false);
select public.approve_expense(
  current_setting('pactora.test.acct_org')::uuid,
  current_setting('pactora.test.acc_expense')::uuid
);
select 1 / case when exists(
  select 1 from public.accounting_source_postings p
  join public.accounting_journals j on j.id=p.journal_id and j.status='posted'
  where p.organization_id=current_setting('pactora.test.acct_org')::uuid
    and p.source_type='supplier_expense'
    and p.source_id=current_setting('pactora.test.acc_expense')::uuid
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=current_setting('pactora.test.acc_60')::uuid and l.side='debit' and l.amount_minor=11800)
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=current_setting('pactora.test.acc_40')::uuid and l.side='credit' and l.amount_minor=11800)
) then 1 else 0 end;

select public.create_cash_account(
  current_setting('pactora.test.acct_org')::uuid,'Banque de test fournisseur','bank','XOF',100000,current_date
) as acc_expense_cash \gset
select public.record_expense_payment_with_account(
  current_setting('pactora.test.acct_org')::uuid,
  current_setting('pactora.test.acc_expense')::uuid,
  11800,current_date,'bank_transfer',:'acc_expense_cash',null,'Paiement fournisseur test'
) as acc_expense_payment \gset
select 1 / case when exists(
  select 1 from public.accounting_source_postings p
  join public.accounting_journals j on j.id=p.journal_id and j.status='posted'
  where p.organization_id=current_setting('pactora.test.acct_org')::uuid
    and p.source_type='expense_payment'
    and p.source_id=:'acc_expense_payment'::uuid
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=current_setting('pactora.test.acc_40')::uuid and l.side='debit' and l.amount_minor=11800)
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id and l.account_id=current_setting('pactora.test.acc_52')::uuid and l.side='credit' and l.amount_minor=11800)
) then 1 else 0 end;
select 1 / case when (
  select status='paid' from public.expenses where id=current_setting('pactora.test.acc_expense')::uuid
) then 1 else 0 end;

-- A posted expense cannot be voided directly; reverse its journal first.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.create_expense_with_lines(
  current_setting('pactora.test.acct_org')::uuid,null,'supplies','Achat à annuler après contre-passation',
  current_date,current_date+15,'XOF','Test garde annulation',
  jsonb_build_array(jsonb_build_object('description','Consommables','quantity',1,'unit_price_minor',2000,'tax_rate',0))
) as acc_expense_void \gset
select set_config('pactora.test.acc_expense_void', :'acc_expense_void', false);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"manager@example.test"}',false);
select public.approve_expense(
  current_setting('pactora.test.acct_org')::uuid,
  current_setting('pactora.test.acc_expense_void')::uuid
);
select 1 / case when not has_table_privilege('authenticated','public.expenses','UPDATE') then 1 else 0 end;
reset role;
do $test$
begin
  begin
    update public.expenses set status='void'
    where id=current_setting('pactora.test.acc_expense_void')::uuid;
    raise exception 'A posted supplier expense was voided without reversal';
  exception when check_violation then null;
  end;
end;
$test$;
select journal_id as acc_expense_void_journal
from public.accounting_source_postings
where organization_id=current_setting('pactora.test.acct_org')::uuid
  and source_type='supplier_expense'
  and source_id=current_setting('pactora.test.acc_expense_void')::uuid \gset
select public.reverse_accounting_journal(
  current_setting('pactora.test.acct_org')::uuid,
  :'acc_expense_void_journal'::uuid,
  current_date,'Annulation contrôlée de la dépense'
);
update public.expenses set status='void'
where id=current_setting('pactora.test.acc_expense_void')::uuid;
select 1 / case when (
  select status='void' from public.expenses where id=current_setting('pactora.test.acc_expense_void')::uuid
) then 1 else 0 end;

-- Internal accounting source processing is not directly callable through PostgREST.
select 1 / case when not has_function_privilege(
  'anon','public.process_accounting_source_posting(uuid,text,uuid)','EXECUTE'
) then 1 else 0 end;
select 1 / case when not has_function_privilege(
  'authenticated','public.process_accounting_source_posting(uuid,text,uuid)','EXECUTE'
) then 1 else 0 end;
select 1 / case when has_function_privilege(
  'authenticated','public.process_pending_accounting_postings(uuid,integer)','EXECUTE'
) then 1 else 0 end;
