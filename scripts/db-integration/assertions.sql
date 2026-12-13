\set ON_ERROR_STOP on

-- Seed three independent Auth identities. The profile trigger is installed by migration 001.
insert into auth.users (id, email, raw_user_meta_data) values
  ('10000000-0000-4000-8000-000000000001', 'owner@example.test', '{"full_name":"Owner"}'),
  ('20000000-0000-4000-8000-000000000002', 'viewer@example.test', '{"full_name":"Viewer"}'),
  ('30000000-0000-4000-8000-000000000003', 'outsider@example.test', '{"full_name":"Outsider"}');

-- Owner creates an organization and invites the second identity as viewer.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.create_organization('PACTORA Test Org', 'pactora-test-org') as org_a \gset
select invitation_id as invite_id
from public.create_org_invitation(
  :'org_a', 'viewer@example.test', 'viewer',
  encode(public.digest('integration-test-invite', 'sha256'), 'hex')
) \gset

-- Invitee accepts using the exact invited email; the role is viewer.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.accept_org_invitation(encode(public.digest('integration-test-invite', 'sha256'), 'hex'));
select public.create_organization('Second Test Org', 'second-test-org') as org_b \gset

-- A viewer cannot change organization settings or create documents.
do $test$
begin
  begin
    perform public.update_organization_settings(
      (select id from public.organizations where slug = 'pactora-test-org'),
      '{"name":"Unauthorized rename","country_code":"BF","currency_code":"XOF","timezone":"Africa/Ouagadougou","locale":"fr-FR"}'::jsonb
    );
    raise exception 'Viewer unexpectedly changed organization settings';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.documents (organization_id, title, created_by)
    values ((select id from public.organizations where slug = 'pactora-test-org'), 'Viewer must not create', auth.uid());
    raise exception 'Viewer unexpectedly created a document';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.create_sales_document_with_lines(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null,
      'VIEWER-SALES-DENIED',
      'quote',
      'XOF',
      current_date,
      null,
      null,
      '[{"description":"Viewer line","quantity":1,"unit_price_minor":100,"tax_rate":0}]'::jsonb
    );
    raise exception 'Viewer unexpectedly created a sales document';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

-- The outsider cannot read the first or second organization through RLS.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end from public.organizations where id in (:'org_a', :'org_b');

-- Owner changes the organization profile. Audit must record field names, not values.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_organization_settings(
  :'org_a',
  '{"name":"PACTORA Test Org Updated","legal_name":"PACTORA Test Org SARL","contact_email":"contact@example.test","contact_phone":"+22670000000","address_line1":"Avenue Test","address_line2":"","city":"Ouagadougou","region":"Centre","postal_code":"","country_code":"BF","currency_code":"XOF","timezone":"Africa/Ouagadougou","locale":"fr-FR"}'::jsonb
);
select 1 / case when count(*) = 1
  and bool_and(metadata ? 'changed_fields')
  and not bool_or(metadata::text like '%PACTORA Test Org Updated%')
  then 1 else 0 end
from public.audit_logs
where organization_id = :'org_a' and action = 'organization.settings_updated';

-- Repeating identical settings is a no-op: no duplicate audit event.
select public.update_organization_settings(
  :'org_a',
  '{"name":"PACTORA Test Org Updated","legal_name":"PACTORA Test Org SARL","contact_email":"contact@example.test","contact_phone":"+22670000000","address_line1":"Avenue Test","address_line2":"","city":"Ouagadougou","region":"Centre","postal_code":"","country_code":"BF","currency_code":"XOF","timezone":"Africa/Ouagadougou","locale":"fr-FR"}'::jsonb
);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where organization_id = :'org_a' and action = 'organization.settings_updated';

-- Owner promotes the invited user to member. Member can create a document.
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'active');

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select gen_random_uuid() as document_id \gset
select gen_random_uuid() as version_id \gset
insert into public.documents (id, organization_id, title, created_by)
values (:'document_id', :'org_a', 'Member-created document', auth.uid());

-- Uploaded objects remain unreadable until a matching immutable version is registered.
insert into storage.objects (bucket_id, name)
values ('pactora-private-documents', :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf');
select 1 / case when count(*) = 0 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-private-documents'
  and name = :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf';

insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, created_by
) values (
  :'version_id', :'document_id', :'org_a', 1,
  :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf',
  'document.pdf', 'application/pdf', 1024, auth.uid()
);

select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-private-documents'
  and name = :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf';

-- The client cannot write to the append-only audit log directly.
do $test$
begin
  begin
    insert into public.audit_logs (organization_id, action, entity_type)
    values ((select id from public.organizations where slug = 'pactora-test-org'), 'forged.event', 'test');
    raise exception 'Authenticated user unexpectedly wrote an audit event';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;


-- Commercial ledger: database-derived totals, invoice-only payments and immutable aggregates.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'member',
  'active'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);

insert into public.business_contacts (
  organization_id, kind, display_name, created_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  'customer', 'Commercial Test Customer', auth.uid()
) returning id as commercial_contact_id \gset

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id',
  'AUTO',
  'quote',
  'XOF',
  current_date,
  current_date + 14,
  null,
  '[{"description":"Service A","quantity":2.5,"unit_price_minor":10000,"tax_rate":20,"line_subtotal_minor":999999,"line_total_minor":999999}]'::jsonb
) as quote_id \gset

select 1 / case when count(*) = 1
  and min(subtotal_minor) = 25000
  and min(tax_minor) = 5000
  and min(total_minor) = 30000
  and min(status) = 'draft'
  then 1 else 0 end
from public.sales_documents
where id = :'quote_id'
  and document_number ~ '^DEV-[0-9]{4}-[0-9]{5}

-- A failed line insert must roll back the document header and audit event atomically.
do $test$
begin
  begin
    perform public.create_sales_document_with_lines(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null,
      'QUOTE-INTEGRATION-ROLLBACK',
      'quote',
      'XOF',
      current_date,
      null,
      null,
      '[{"description":"Invalid quantity","quantity":0,"unit_price_minor":100,"tax_rate":0}]'::jsonb
    );
    raise exception 'Invalid document line unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;
select 1 / case when count(*) = 0 then 1 else 0 end
from public.sales_documents where document_number = 'QUOTE-INTEGRATION-ROLLBACK';

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id',
  'AUTO',
  'invoice',
  'XOF',
  current_date,
  current_date + 14,
  null,
  '[{"description":"Service B","quantity":2.5,"unit_price_minor":10000,"tax_rate":20}]'::jsonb
 ) as invoice_id \gset

select 1 / case when count(*) = 1
  and min(document_number) ~ '^FAC-[0-9]{4}-[0-9]{5}$'
  then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'manager',
  'active'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);

update public.sales_documents set status = 'sent'
where id = :'invoice_id';

-- Managers can post a payment; a partial payment must update the invoice status.
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 10000, 'XOF', 'mobile_money', auth.uid()
);
select 1 / case when count(*) = 1 and min(status) = 'partially_paid' then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- Reject an amount one minor unit above the outstanding balance before posting the valid remainder.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where id = :'invoice_id'),
      20001, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Overpayment unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;
select 1 / case when count(*) = 1 then 1 else 0 end
from public.sales_payments where sales_document_id = :'invoice_id';

-- The remaining balance closes the invoice exactly.
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 20000, 'XOF', 'cash', auth.uid()
);
select 1 / case when count(*) = 1 and min(status) = 'paid' then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- A paid invoice cannot move backwards to a draft/sent state.
do $test$
begin
  begin
    update public.sales_documents set status = 'sent'
    where id = :'invoice_id';
    raise exception 'Paid invoice unexpectedly moved backwards';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- A quote cannot receive a payment even when the actor is a manager.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where id = :'quote_id'),
      1, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Quote payment unexpectedly succeeded';
  exception when insufficient_privilege or check_violation then
    null;
  end;
end;
$test$;

-- A manager cannot alter database-calculated aggregate totals directly.
do $test$
begin
  begin
    update public.sales_documents set total_minor = 1
    where id = :'invoice_id';
    raise exception 'Direct aggregate total update unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

select action, entity_type, count(*) as event_count
from public.audit_logs
where organization_id = (select id from public.organizations where slug = 'pactora-test-org')
  and action in ('sales_document.created', 'sales_document.status_changed', 'payment.recorded')
  and entity_id in (
    select id from public.sales_documents
    where id in (:'quote_id', :'invoice_id')
    union
    select id from public.sales_payments
    where sales_document_id = :'invoice_id'
  )
group by action, entity_type
order by action;

\echo 'Database integration assertions passed.'
;

-- A failed line insert must roll back the document header and audit event atomically.
do $test$
begin
  begin
    perform public.create_sales_document_with_lines(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null,
      'QUOTE-INTEGRATION-ROLLBACK',
      'quote',
      'XOF',
      current_date,
      null,
      null,
      '[{"description":"Invalid quantity","quantity":0,"unit_price_minor":100,"tax_rate":0}]'::jsonb
    );
    raise exception 'Invalid document line unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;
select 1 / case when count(*) = 0 then 1 else 0 end
from public.sales_documents where document_number = 'QUOTE-INTEGRATION-ROLLBACK';

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id',
  'AUTO',
  'invoice',
  'XOF',
  current_date,
  current_date + 14,
  null,
  '[{"description":"Service B","quantity":2.5,"unit_price_minor":10000,"tax_rate":20}]'::jsonb
 ) as invoice_id \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'manager',
  'active'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);

update public.sales_documents set status = 'sent'
where id = :'invoice_id';

-- Managers can post a payment; a partial payment must update the invoice status.
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 10000, 'XOF', 'mobile_money', auth.uid()
);
select 1 / case when count(*) = 1 and min(status) = 'partially_paid' then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- Reject an amount one minor unit above the outstanding balance before posting the valid remainder.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'INVOICE-INTEGRATION-001'),
      20001, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Overpayment unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;
select 1 / case when count(*) = 1 then 1 else 0 end
from public.sales_payments where sales_document_id = :'invoice_id';

-- The remaining balance closes the invoice exactly.
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 20000, 'XOF', 'cash', auth.uid()
);
select 1 / case when count(*) = 1 and min(status) = 'paid' then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- A paid invoice cannot move backwards to a draft/sent state.
do $test$
begin
  begin
    update public.sales_documents set status = 'sent'
    where document_number = 'INVOICE-INTEGRATION-001';
    raise exception 'Paid invoice unexpectedly moved backwards';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- A quote cannot receive a payment even when the actor is a manager.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'QUOTE-INTEGRATION-001'),
      1, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Quote payment unexpectedly succeeded';
  exception when insufficient_privilege or check_violation then
    null;
  end;
end;
$test$;

-- A manager cannot alter database-calculated aggregate totals directly.
do $test$
begin
  begin
    update public.sales_documents set total_minor = 1
    where id = (select id from public.sales_documents where document_number = 'INVOICE-INTEGRATION-001');
    raise exception 'Direct aggregate total update unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

select action, entity_type, count(*) as event_count
from public.audit_logs
where organization_id = (select id from public.organizations where slug = 'pactora-test-org')
  and action in ('sales_document.created', 'sales_document.status_changed', 'payment.recorded')
  and entity_id in (
    select id from public.sales_documents
    where document_number in ('QUOTE-INTEGRATION-001', 'INVOICE-INTEGRATION-001')
    union
    select id from public.sales_payments
    where sales_document_id = :'invoice_id'
  )
group by action, entity_type
order by action;

\echo 'Database integration assertions passed.'
