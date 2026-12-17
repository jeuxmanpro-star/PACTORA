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

-- New versions cannot be registered without a well-formed SHA-256 digest.
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.document_id', :'document_id', false);
select set_config('pactora.test.version_id', :'version_id', false);
do $test$
begin
  begin
    insert into public.document_versions (
      id, document_id, organization_id, version_number, storage_path,
      original_filename, mime_type, byte_size, created_by
    ) values (
      current_setting('pactora.test.version_id')::uuid,
      current_setting('pactora.test.document_id')::uuid,
      current_setting('pactora.test.org_a')::uuid, 1,
      current_setting('pactora.test.org_a') || '/' || current_setting('pactora.test.document_id') || '/' || current_setting('pactora.test.version_id') || '/document.pdf',
      'document.pdf', 'application/pdf', 1024, auth.uid()
    );
    raise exception 'A document version without a checksum was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.document_versions (
      id, document_id, organization_id, version_number, storage_path,
      original_filename, mime_type, byte_size, checksum_sha256, created_by
    ) values (
      current_setting('pactora.test.version_id')::uuid,
      current_setting('pactora.test.document_id')::uuid,
      current_setting('pactora.test.org_a')::uuid, 1,
      current_setting('pactora.test.org_a') || '/' || current_setting('pactora.test.document_id') || '/' || current_setting('pactora.test.version_id') || '/document.pdf',
      'document.pdf', 'application/pdf', 1024, 'not-a-sha256-digest', auth.uid()
    );
    raise exception 'A document version with a malformed checksum was accepted';
  exception when check_violation then null;
  end;
end;
$test$;

insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, checksum_sha256, created_by
) values (
  current_setting('pactora.test.version_id')::uuid,
  current_setting('pactora.test.document_id')::uuid,
  current_setting('pactora.test.org_a')::uuid, 1,
  current_setting('pactora.test.org_a') || '/' || current_setting('pactora.test.document_id') || '/' || current_setting('pactora.test.version_id') || '/document.pdf',
  'document.pdf', 'application/pdf', 1024, repeat('a', 64), auth.uid()
);

-- Run as the migration-test database owner so trigger behavior is tested independently of API grants.
reset role;
do $test$
begin
  begin
    update public.document_versions
    set checksum_sha256 = repeat('b', 64)
    where id = current_setting('pactora.test.version_id')::uuid;
    raise exception 'A document version checksum was mutable';
  exception when check_violation then null;
  end;
  begin
    delete from public.document_versions
    where id = current_setting('pactora.test.version_id')::uuid;
    raise exception 'A document version was deletable';
  exception when check_violation then null;
  end;
end;
$test$;
set role authenticated;

select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-private-documents'
  and name = :'org_a' || '/' || current_setting('pactora.test.document_id')::uuid || '/' || current_setting('pactora.test.version_id')::uuid || '/document.pdf';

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


-- Commercial ledger: database-derived totals, permissions, automatic numbering and payment invariants.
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

insert into public.business_contacts (organization_id, kind, display_name, created_by)
values ((select id from public.organizations where slug = 'pactora-test-org'),
        'customer', 'Commercial Test Customer', auth.uid())
returning id as commercial_contact_id \gset

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'quote', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Service A","quantity":2.5,"unit_price_minor":10000,"tax_rate":20,"line_subtotal_minor":999999,"line_total_minor":999999}]'::jsonb
) as quote_id \gset

select 1 / case when count(*) = 1
  and min(subtotal_minor) = 25000
  and min(tax_minor) = 5000
  and min(total_minor) = 30000
  and min(status) = 'draft'
  and min(document_number) ~ '^DEV-[0-9]{4}-[0-9]{5}$'
  then 1 else 0 end
from public.sales_documents where id = :'quote_id';

-- Invalid lines roll back the header, number allocation and audit event.
do $test$
begin
  begin
    perform public.create_sales_document_with_lines(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null, 'AUTO', 'quote', 'XOF', current_date, null, null,
      '[{"description":"Invalid quantity","quantity":0,"unit_price_minor":100,"tax_rate":0}]'::jsonb
    );
    raise exception 'Invalid document line unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;
select 1 / case when count(*) = 1 then 1 else 0 end
from public.sales_documents where document_number like 'DEV-' || extract(year from current_date)::int || '-%';
do $test$
begin
  begin
    perform count(*) from public.sales_document_sequences;
    raise exception 'Authenticated user unexpectedly read private numbering counters';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

reset role;
select 1 / case when count(*) = 1 and min(last_issued) = 1 then 1 else 0 end
from public.sales_document_sequences
where document_type = 'quote' and document_year = extract(year from current_date)::int;
set role authenticated;

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Service B","quantity":2.5,"unit_price_minor":10000,"tax_rate":20}]'::jsonb
) as invoice_id \gset

select 1 / case when count(*) = 1
  and min(document_number) ~ '^FAC-[0-9]{4}-[0-9]{5}$'
  then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- Promote the member to manager: issuing and collecting payments are manager operations.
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

update public.sales_documents set status = 'sent' where id = :'invoice_id';
update public.sales_documents set status = 'sent' where id = :'quote_id';
update public.sales_documents set status = 'accepted' where id = :'quote_id';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 10000, 'XOF', 'mobile_money', auth.uid()
);
select 1 / case when count(*) = 1
  and min(receipt_number) ~ '^REC-[0-9]{4}-[0-9]{5}
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'invoice' and issue_date = current_date),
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

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 20000, 'XOF', 'cash', auth.uid()
);
select 1 / case when count(*) = 1 and min(status) = 'paid' then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- Both partial and final confirmed payments receive distinct, traceable receipts.
select 1 / case when count(*) = 2
  and count(distinct receipt_number) = 2
  and sum(amount_minor) = 30000
  and count(distinct sales_payment_id) = 2
  then 1 else 0 end
from public.payment_receipts
where sales_document_id = :'invoice_id';

-- Paid invoices cannot move backwards to sent.
do $test$
begin
  begin
    update public.sales_documents set status = 'sent'
    where document_type = 'invoice' and issue_date = current_date;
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
      (select id from public.sales_documents where document_type = 'quote' and status = 'accepted' and issue_date = current_date),
      1, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Quote payment unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- Convert an accepted quote once into a draft invoice, preserving its line values.
select public.convert_accepted_quote_to_invoice(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'quote_id',
  current_date,
  current_date + 30
) as converted_invoice_id \gset

select 1 / case when count(*) = 1
  and min(document_type) = 'invoice'
  and min(status) = 'draft'
  and min(source_document_id::text) = :'quote_id'
  and min(total_minor) = 30000
  and min(document_number) ~ '^FAC-[0-9]{4}-[0-9]{5}$'
  then 1 else 0 end
from public.sales_documents where id = :'converted_invoice_id';

select 1 / case when count(*) = 1
  and min(description) = 'Service A'
  and min(line_total_minor) = 30000
  then 1 else 0 end
from public.sales_document_lines where sales_document_id = :'converted_invoice_id';

-- A rejected quote remains historical and cannot be converted.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'quote', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Declined service","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as rejected_quote_id \gset
update public.sales_documents set status = 'sent' where id = :'rejected_quote_id';
update public.sales_documents set status = 'rejected' where id = :'rejected_quote_id';

do $test$
begin
  begin
    perform public.convert_accepted_quote_to_invoice(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'quote' and status = 'rejected' and issue_date = current_date),
      current_date,
      null
    );
    raise exception 'Rejected quote was unexpectedly converted';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- The source quote cannot be converted twice.
do $test$
begin
  begin
    perform public.convert_accepted_quote_to_invoice(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'quote' and status = 'accepted' and issue_date = current_date),
      current_date,
      null
    );
    raise exception 'Quote was converted more than once';
  exception when unique_violation then
    null;
  end;
end;
$test$;

-- A converted quote cannot be rejected or voided.
do $test$
begin
  begin
    update public.sales_documents set status = 'void'
    where document_type = 'quote' and status = 'accepted' and issue_date = current_date;
    raise exception 'Converted quote status unexpectedly changed';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- The source quote's commercial terms are frozen after conversion.
do $test$
begin
  begin
    update public.sales_documents set notes = 'Tampered after conversion'
    where document_type = 'quote' and status = 'accepted' and issue_date = current_date;
    raise exception 'Converted quote terms unexpectedly changed';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- Clients cannot alter database-calculated aggregate totals directly.
do $test$
begin
  begin
    update public.sales_documents set total_minor = 1
    where document_type = 'invoice' and issue_date = current_date;
    raise exception 'Direct aggregate total update unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

-- Audit events are visible only to organization administrators.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select 1 / case when count(*) = 4 then 1 else 0 end
from public.audit_logs
where action = 'sales_document.created'
  and entity_id in (:'quote_id', :'invoice_id', :'converted_invoice_id', :'rejected_quote_id')
  and metadata ->> 'document_number' ~ '^(DEV|FAC)-[0-9]{4}-[0-9]{5}$';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'sales_document.converted_from_quote'
  and entity_id = :'converted_invoice_id'
  and metadata ->> 'source_quote_id' = :'quote_id';


-- Credit notes reserve invoice value and are not negative cash payments.
select public.create_credit_note_from_invoice(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', current_date, 'Partial service credit',
  '[{"description":"Service adjustment","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as credit_note_id \gset

select 1 / case when count(*) = 1
  and min(document_type) = 'credit_note'
  and min(status) = 'draft'
  and min(credited_invoice_id::text) = :'invoice_id'
  and min(document_number) ~ '^AVO-[0-9]{4}-[0-9]{5}$'
  and min(total_minor) = 5000
  then 1 else 0 end
from public.sales_documents where id = :'credit_note_id';

-- The generic RPC cannot create an unlinked credit note.
do $test$
begin
  begin
    perform public.create_sales_document_with_lines(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null, 'AUTO', 'credit_note', 'XOF', current_date, null, null,
      '[{"description":"Unlinked credit","quantity":1,"unit_price_minor":1,"tax_rate":0}]'::jsonb
    );
    raise exception 'Unlinked credit note unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

-- Credit-note reservations cannot exceed the source invoice total.
do $test$
begin
  begin
    perform public.create_credit_note_from_invoice(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'), current_date, 'Excess credit',
      '[{"description":"Excess adjustment","quantity":1,"unit_price_minor":25001,"tax_rate":0}]'::jsonb
    );
    raise exception 'Over-credit unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

update public.sales_documents set status = 'sent' where id = :'credit_note_id';

insert into public.sales_refunds (
  organization_id, sales_document_id, credit_note_id,
  amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', :'credit_note_id', 4000, 'XOF', 'mobile_money', auth.uid()
);

select 1 / case when count(*) = 1 and sum(amount_minor) = 4000 then 1 else 0 end
from public.sales_refunds where sales_document_id = :'invoice_id';

-- Refunds allocated to a credit note cannot exceed that note's issued amount.
do $test$
begin
  begin
    insert into public.sales_refunds (
      organization_id, sales_document_id, credit_note_id,
      amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'), (select id from public.sales_documents where document_number = 'AVO-' || extract(year from current_date)::int || '-00001'), 1001, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Refund exceeded linked credit note amount';
  exception when check_violation then null;
  end;
end;
$test$;

-- Unallocated refunds still cannot exceed cash actually received.
do $test$
begin
  begin
    insert into public.sales_refunds (
      organization_id, sales_document_id, amount_minor,
      currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'), 26001, 'XOF', 'bank_transfer', auth.uid()
    );
    raise exception 'Refund exceeded received cash';
  exception when check_violation then null;
  end;
end;
$test$;

-- Refund ledger rows are append-only.
do $test$
begin
  begin
    update public.sales_refunds set notes = 'tampered'
    where sales_document_id = (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001');
    raise exception 'Refund update unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A credit note with a recorded cash refund cannot be voided retroactively.
do $test$
begin
  begin
    update public.sales_documents set status = 'void'
    where document_type = 'credit_note'
      and credited_invoice_id = (
        select id from public.sales_documents
        where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'
      );
    raise exception 'Refunded credit note unexpectedly voided';
  exception when check_violation then null;
  end;
end;
$test$;

select 1 / case when count(*) = 1 and min(status) = 'sent' then 1 else 0 end
from public.sales_documents
where document_type = 'credit_note'
  and credited_invoice_id = (
    select id from public.sales_documents
    where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'
  );


-- Issued credit notes reduce the amount that can still be collected on an invoice.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  null, 'AUTO', 'invoice', 'XOF', current_date, null, 'Net receivable test',
  '[{"description":"Net balance invoice","quantity":1,"unit_price_minor":25000,"tax_rate":0}]'::jsonb
) as net_invoice_id \gset

update public.sales_documents set status = 'sent'
where id = :'net_invoice_id';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', 10000, 'XOF', current_date, 'cash', auth.uid()
);

select public.create_credit_note_from_invoice(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', current_date, 'Issued credit changes receivable',
  '[{"description":"Credit adjustment","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as net_credit_note_id \gset

update public.sales_documents set status = 'sent'
where id = :'net_credit_note_id';

-- The remaining net receivable is 10,000 XOF; a 10,001 XOF payment must fail.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency,
      payment_date, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where notes = 'Net receivable test' and document_type = 'invoice'),
      10001, 'XOF', current_date, 'cash', auth.uid()
    );
    raise exception 'Payment exceeded the net receivable after an issued credit note';
  exception when check_violation then null;
  end;
end;
$test$;


-- Reconciliation follows the net receivable, not the gross invoice total.
-- After 10,000 XOF cash and a 5,000 XOF issued credit on a 25,000 XOF
-- invoice, the remaining 10,000 XOF payment settles the invoice.
select 1 / case when count(*) = 1 and min(status) = 'partially_paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', 10000, 'XOF', current_date, 'cash', auth.uid()
);

select 1 / case when count(*) = 1 and min(status) = 'paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';

-- A 1,000 XOF refund reopens the settled invoice to partially_paid.
insert into public.sales_refunds (
  organization_id, sales_document_id, credit_note_id,
  amount_minor, currency, refund_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', :'net_credit_note_id',
  1000, 'XOF', current_date, 'mobile_money', auth.uid()
);

select 1 / case when count(*) = 1 and min(status) = 'partially_paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';

-- A further 1,000 XOF payment settles the reopened invoice again.
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', 1000, 'XOF', current_date, 'cash', auth.uid()
);

select 1 / case when count(*) = 1 and min(status) = 'paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';


-- Expense management: supplier validation, approval separation and outgoing cash ledger.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

insert into public.business_contacts (organization_id, kind, display_name, created_by)
values ((select id from public.organizations where slug = 'pactora-test-org'),
        'supplier', 'PACTORA Test Supplier', auth.uid())
returning id as expense_supplier_id \gset

select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Office supplies purchase',
  current_date,
  current_date + 14,
  'XOF',
  'Outgoing payment integration test',
  '[{"description":"Paper and stationery","quantity":2,"unit_price_minor":5000,"tax_rate":0},{"description":"Printer ink","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as expense_id \gset

select 1 / case when count(*) = 1
  and min(expense_number) like 'DEP-%'
  and char_length(min(expense_number)) = 14
  and min(status) = 'draft'
  and min(subtotal_minor) = 15000
  and min(tax_minor) = 0
  and min(total_minor) = 15000
  then 1 else 0 end
from public.expenses where id = :'expense_id';

-- A member may prepare an expense but cannot approve it or move money.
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

do $test$
begin
  begin
    perform public.approve_expense(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'Office supplies purchase')
    );
    raise exception 'A member unexpectedly approved an expense';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_expense_payment(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'Office supplies purchase'),
      1, current_date, 'cash', null, null
    );
    raise exception 'A member unexpectedly recorded an outgoing payment';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_id'
);

select 1 / case when count(*) = 1 and min(status) = 'approved'
  and min(approved_by::text) = '10000000-0000-4000-8000-000000000001'
  then 1 else 0 end
from public.expenses where id = :'expense_id';

-- Direct table writes must be denied; privileged status transitions are covered by RPC tests.
reset role;
do $test$
begin
  begin
    update public.expenses set status = 'partially_paid'
    where description = 'Office supplies purchase';
    raise exception 'Unpaid expense was marked partially_paid without a ledger entry';
  exception when check_violation or insufficient_privilege then null;
  end;
  begin
    update public.expenses set status = 'paid'
    where description = 'Office supplies purchase';
    raise exception 'Unpaid expense was marked paid without a ledger entry';
  exception when check_violation or insufficient_privilege then null;
  end;
end;
$test$;
set role authenticated;

-- Approved financial terms cannot be changed through the authenticated SQL session.
reset role;
do $test$
begin
  begin
    update public.expenses set total_minor = 1
    where id = (select id from public.expenses where description = 'Office supplies purchase');
    raise exception 'Approved expense total unexpectedly changed';
  exception when check_violation or insufficient_privilege then null;
  end;
end;
$test$;

-- The authenticated manager cannot record an outgoing overpayment.
set role authenticated;
do $test$
begin
  begin
    perform public.record_expense_payment(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'Office supplies purchase'),
      15001, current_date, 'cash', null, null
    );
    raise exception 'Outgoing overpayment unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

select public.record_expense_payment(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_id', 5000, current_date, 'mobile_money', 'EXP-PAY-001', 'First instalment'
) as expense_payment_one \gset

select 1 / case when count(*) = 1 and min(status) = 'partially_paid'
  then 1 else 0 end
from public.expenses where id = :'expense_id';

select public.record_expense_payment(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_id', 10000, current_date, 'bank_transfer', 'EXP-PAY-002', 'Final instalment'
) as expense_payment_two \gset

select 1 / case when count(*) = 1 and min(status) = 'paid'
  then 1 else 0 end
from public.expenses where id = :'expense_id';

select 1 / case when count(*) = 2 and sum(amount_minor) = 15000
  then 1 else 0 end
from public.expense_payments where expense_id = :'expense_id';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'expense.created' and entity_id = :'expense_id';

select 1 / case when count(*) = 2 then 1 else 0 end
from public.audit_logs
where action = 'expense.payment_recorded' and entity_id in (:'expense_payment_one', :'expense_payment_two');

-- The outgoing-payment ledger is immutable even if a privileged SQL path is used.
reset role;
do $test$
begin
  begin
    update public.expense_payments set notes = 'tampered'
    where id = (select id from public.expense_payments where expense_id = (select id from public.expenses where description = 'Office supplies purchase') limit 1);
    raise exception 'Outgoing payment update unexpectedly succeeded';
  exception when check_violation or insufficient_privilege then null;
  end;
  begin
    delete from public.expense_payments
    where id = (select id from public.expense_payments where expense_id = (select id from public.expenses where description = 'Office supplies purchase') limit 1);
    raise exception 'Outgoing payment deletion unexpectedly succeeded';
  exception when check_violation or insufficient_privilege then null;
  end;
end;
$test$;

-- Voiding an approved but unpaid expense clears approval metadata atomically.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Approved expense voiding test',
  current_date,
  null,
  'XOF',
  null,
  '[{"description":"Unused order","quantity":1,"unit_price_minor":2500,"tax_rate":0}]'::jsonb
) as void_expense_id \gset
select public.approve_expense(:'org_a', :'void_expense_id');
reset role;
update public.expenses set status = 'void' where id = :'void_expense_id';
select 1 / case when count(*) = 1
  and min(status) = 'void'
  and bool_and(approved_by is null)
  and bool_and(approved_at is null)
  then 1 else 0 end
from public.expenses where id = :'void_expense_id';

-- An unrelated organization cannot see the expense through RLS.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.expenses where id = :'expense_id';

\echo 'Database integration assertions passed.'


-- Expense budget lifecycle: editable draft, manager activation, immutable allocations,
-- and separate committed-obligation versus cash-paid reporting.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- A second approved expense is only partially paid. Budget reporting must not
-- confuse the full committed amount with the smaller cash payment.
select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Partially paid supplies',
  current_date,
  current_date + 7,
  'XOF',
  null,
  '[{"description":"Packaging materials","quantity":1,"unit_price_minor":10000,"tax_rate":0}]'::jsonb
) as budget_partial_expense_id \gset
select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'budget_partial_expense_id'
);
select public.record_expense_payment(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'budget_partial_expense_id', 4000, current_date, 'cash', null, null
);

select public.save_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  null,
  'Operating budget test',
  current_date,
  current_date,
  'XOF',
  '[{"category":"supplies","amount_minor":30000}]'::jsonb
) as expense_budget_id \gset

select public.save_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_budget_id',
  'Operating budget revised',
  current_date,
  current_date,
  'XOF',
  '[{"category":"supplies","amount_minor":30000}]'::jsonb
);

select 1 / case when count(*) = 1
  and min(name) = 'Operating budget revised'
  and min(status) = 'draft'
  then 1 else 0 end
from public.expense_budgets where id = :'expense_budget_id';

select public.activate_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_budget_id'
);

select 1 / case when count(*) = 1
  and min(budget_status) = 'active'
  and min(budgeted_minor) = 30000
  and min(committed_minor) = 25000
  and min(paid_cash_minor) = 19000
  and min(remaining_minor) = 5000
  then 1 else 0 end
from public.expense_budget_performance
where budget_id = :'expense_budget_id' and category = 'supplies';

-- A regular member cannot create a budget, even with a valid payload.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
do $test$
begin
  begin
    perform public.save_expense_budget(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null, 'Member budget attempt', current_date, current_date + 1,
      'XOF', '[{"category":"supplies","amount_minor":1000}]'::jsonb
    );
    raise exception 'A regular member unexpectedly created a budget';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- An active budget cannot be edited through its RPC.
do $test$
begin
  begin
    perform public.save_expense_budget(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expense_budgets where name = 'Operating budget revised'),
      'Attempted active budget edit',
      current_date,
      current_date,
      'XOF',
      '[{"category":"supplies","amount_minor":1}]'::jsonb
    );
    raise exception 'Active budget unexpectedly accepted an edit';
  exception when no_data_found then null;
  end;
end;
$test$;

-- A second active budget cannot overlap the same organization's currency period.
select public.save_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  null,
  'Overlapping budget test',
  current_date - 1,
  current_date,
  'XOF',
  '[{"category":"supplies","amount_minor":1000}]'::jsonb
) as overlapping_budget_id \gset

do $test$
begin
  begin
    perform public.activate_expense_budget(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expense_budgets where name = 'Overlapping budget test')
    );
    raise exception 'Overlapping active budget unexpectedly activated';
  exception when check_violation then null;
  end;
end;
$test$;

-- Even a privileged SQL path cannot mutate allocations after activation.
reset role;
do $test$
begin
  begin
    update public.expense_budget_lines
    set amount_minor = 1
    where budget_id = (select id from public.expense_budgets where name = 'Operating budget revised');
    raise exception 'Active budget allocation unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    update public.expense_budget_lines
    set budget_id = (select id from public.expense_budgets where name = 'Overlapping budget test')
    where budget_id = (select id from public.expense_budgets where name = 'Operating budget revised');
    raise exception 'An active allocation unexpectedly moved to another budget';
  exception when check_violation then null;
  end;
end;
$test$;

-- A different organization member cannot see this budget performance row.
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.expense_budget_performance where budget_id = :'expense_budget_id';


-- Treasury: attributed receipts, refunds, supplier payments and internal transfers
-- must derive account balances without duplicating the underlying financial ledgers.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Main cash desk', 'cash', 'XOF', 5000, current_date
) as cash_account_main_id \gset
select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Mobile wallet', 'mobile_money', 'XOF', 1000, current_date
) as cash_account_mobile_id \gset

-- A fresh issued invoice receives a partially refunded, account-attributed receipt.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Treasury receipt test","quantity":1,"unit_price_minor":10000,"tax_rate":0}]'::jsonb
) as treasury_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'treasury_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_invoice_id', 7500, 'XOF', current_date,
  'mobile_money', auth.uid(), :'cash_account_main_id'
);
insert into public.sales_refunds (
  organization_id, sales_document_id, amount_minor, currency, refund_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_invoice_id', 1000, 'XOF', current_date,
  'cash', auth.uid(), :'cash_account_main_id'
);

-- A supplier payment uses the account-aware RPC; the legacy RPC remains available
-- for historical or not-yet-attributed cash movements.
select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Treasury attributed expense',
  current_date,
  current_date + 7,
  'XOF',
  null,
  '[{"description":"Treasury test supply","quantity":1,"unit_price_minor":2000,"tax_rate":0}]'::jsonb
) as treasury_expense_id \gset
select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_expense_id'
);
select public.record_expense_payment_with_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_expense_id', 2000, current_date, 'bank_transfer',
  :'cash_account_main_id', 'TREASURY-EXP-001', null
) as treasury_expense_payment_id \gset

select public.create_cash_transfer(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'cash_account_main_id', :'cash_account_mobile_id',
  1500, 'XOF', current_date, 'TREASURY-TRANSFER-001', null
) as treasury_transfer_id \gset

select 1 / case when count(*) = 1
  and min(balance_minor) = 8000
  and min(movement_total_minor) = 3000
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_main_id';

select 1 / case when count(*) = 1
  and min(balance_minor) = 2500
  and min(movement_total_minor) = 1500
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_mobile_id';

-- The transfer changes the distribution between accounts, never the organization's
-- aggregate cash position. Legacy, unattributed rows are intentionally excluded.
select 1 / case when sum(balance_minor) = 10500
  then 1 else 0 end
from public.cash_account_balances
where organization_id = (select id from public.organizations where slug = 'pactora-test-org')
  and currency = 'XOF';

select 1 / case when count(*) = 4
  and sum(case when direction = 'in' then amount_minor else -amount_minor end) = 3000
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_main_id';

select 1 / case when count(*) = 1
  and min(movement_type) = 'transfer_in'
  and min(direction) = 'in'
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_mobile_id';

select 1 / case when count(*) = 2 then 1 else 0 end
from public.audit_logs
where action = 'cash_account.created'
  and entity_id in (:'cash_account_main_id', :'cash_account_mobile_id');
select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'cash_transfer.recorded' and entity_id = :'treasury_transfer_id';

-- Reconcile a legacy payment without mutating its immutable source row.
select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Historical reconciliation', 'bank', 'XOF', 0, current_date
) as cash_account_historical_id \gset
select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'cash_account.created'
  and entity_id = :'cash_account_historical_id';

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Legacy receipt attribution test',
  '[{"description":"Legacy receipt attribution test","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as historical_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'historical_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'historical_invoice_id', 600, 'XOF', current_date,
  'bank_transfer', auth.uid()
);

select public.attribute_historical_cash_movement(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'sales_payment',
  (select id from public.sales_payments where sales_document_id = :'historical_invoice_id'),
  :'cash_account_historical_id'
) as historical_attribution_id \gset

select 1 / case when count(*) = 1 and min(balance_minor) = 600
  and min(movement_total_minor) = 600
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_historical_id';

select 1 / case when count(*) = 1 and min(direction) = 'in'
  and min(amount_minor) = 600
  and min(source_type) = 'sales_payment'
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_historical_id';

-- The source payment remains unmodified; the attribution is a separate audit event.
select 1 / case when count(*) = 1 and bool_and(account_id is null)
  then 1 else 0 end
from public.sales_payments
where sales_document_id = :'historical_invoice_id';
select 1 / case when count(*) = 1
  and min(metadata ->> 'source_type') = 'sales_payment'
  and min(metadata ->> 'account_id') = :'cash_account_historical_id'
  then 1 else 0 end
from public.audit_logs
where action = 'cash_movement.attributed'
  and entity_id = :'historical_attribution_id';

do $test$
begin
  begin
    perform public.attribute_historical_cash_movement(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment',
      (select p.id from public.sales_payments p join public.sales_documents d on d.id = p.sales_document_id where d.notes = 'Legacy receipt attribution test'),
      (select id from public.cash_accounts where name = 'Historical reconciliation')
    );
    raise exception 'A historical movement was attributed twice';
  exception when unique_violation then null;
  end;
end;
$test$;

-- A source movement dated before the account's opening date cannot be assigned.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date - 1, current_date + 14, 'Pre-opening movement test',
  '[{"description":"Pre-opening movement test","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as preopening_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'preopening_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'preopening_invoice_id', 100, 'XOF', current_date - 1,
  'bank_transfer', auth.uid()
);
do $test$
begin
  begin
    perform public.attribute_historical_cash_movement(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment',
      (select p.id from public.sales_payments p join public.sales_documents d on d.id = p.sales_document_id where d.notes = 'Pre-opening movement test'),
      (select id from public.cash_accounts where name = 'Historical reconciliation')
    );
    raise exception 'A pre-opening movement was unexpectedly attributed';
  exception when check_violation then null;
  end;
end;
$test$;

-- The successfully attributed source disappears from the queue; the rejected
-- pre-opening movement remains visible to managers for a later valid decision.
select 1 / case when count(*) = 0 then 1 else 0 end
from public.cash_unattributed_movements
where source_id = (select p.id from public.sales_payments p
  join public.sales_documents d on d.id = p.sales_document_id
  where d.notes = 'Legacy receipt attribution test');
select 1 / case when count(*) = 1 and min(source_type) = 'sales_payment'
  then 1 else 0 end
from public.cash_unattributed_movements
where source_id = (select p.id from public.sales_payments p
  join public.sales_documents d on d.id = p.sales_document_id
  where d.notes = 'Pre-opening movement test');

select 1 / case when count(*) = 1
  and min(metadata ->> 'account_id') = :'cash_account_main_id'
  then 1 else 0 end
from public.audit_logs
where action = 'payment.recorded'
  and entity_id = (select id from public.sales_payments where sales_document_id = :'treasury_invoice_id');

select 1 / case when count(*) = 1
  and min(metadata ->> 'account_id') = :'cash_account_main_id'
  then 1 else 0 end
from public.audit_logs
where action = 'refund.recorded'
  and entity_id = (select id from public.sales_refunds where sales_document_id = :'treasury_invoice_id');

select 1 / case when count(*) = 1
  and min(metadata ->> 'account_id') = :'cash_account_main_id'
  then 1 else 0 end
from public.audit_logs
where action = 'expense.payment_recorded' and entity_id = :'treasury_expense_payment_id';

-- A future-dated receipt must not fund a transfer dated today.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Future-dated receipt test',
  '[{"description":"Future receipt must not fund past transfer","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as future_receipt_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'future_receipt_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'future_receipt_invoice_id', 5000, 'XOF', current_date + 1,
  'bank_transfer', auth.uid(), :'cash_account_main_id'
);

-- A future receipt stays in the activity journal but is excluded from today's balance.
select 1 / case when count(*) = 1
  and min(balance_minor) = 8000
  and min(movement_total_minor) = 3000
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_main_id';

select 1 / case when count(*) = 1
  and min(movement_date) = current_date + 1
  and min(amount_minor) = 5000
  and min(direction) = 'in'
  and min(movement_type) = 'receipt'
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_main_id'
  and movement_id = (select id from public.sales_payments
    where sales_document_id = :'future_receipt_invoice_id');

-- Internal transfers cannot create an overdraft or consume a future-dated receipt.
do $test$
declare error_message text;
begin
  begin
    perform public.create_cash_transfer(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      8001, 'XOF', current_date, 'OVERDRAFT-PROBE', null
    );
    raise exception 'A transfer exceeding the available source balance unexpectedly succeeded';
  exception when check_violation then
    get stacked diagnostics error_message = message_text;
    if error_message <> 'Transfer exceeds the available source balance on the transfer date' then
      raise;
    end if;
  end;
  begin
    perform public.create_cash_transfer(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      100, 'XOF', current_date + 1, 'FUTURE-TRANSFER-PROBE', null
    );
    raise exception 'A future-dated posted transfer unexpectedly succeeded';
  exception when invalid_parameter_value then
    get stacked diagnostics error_message = message_text;
    if error_message <> 'A posted cash transfer cannot have a future value date' then
      raise;
    end if;
  end;
end;
$test$;

-- Outgoing movements cannot spend a future-dated receipt or overdraw an account.
select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'No liquidity test account', 'bank', 'XOF', 0, current_date
) as cash_account_no_liquidity_id \gset

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Future-only liquidity test',
  '[{"description":"Future-only liquidity","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as future_only_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'future_only_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'future_only_invoice_id', 5000, 'XOF', current_date + 1,
  'bank_transfer', auth.uid(), :'cash_account_no_liquidity_id'
);

select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id', 'supplies', 'No-liquidity expense',
  current_date, current_date + 7, 'XOF', null,
  '[{"description":"Attempted overdraft","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as no_liquidity_expense_id \gset
select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'no_liquidity_expense_id'
);

do $test$
declare error_message text;
begin
  begin
    perform public.record_expense_payment_with_account(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'No-liquidity expense' order by created_at desc limit 1),
      1, current_date, 'bank_transfer',
      (select id from public.cash_accounts where name = 'No liquidity test account'),
      'NO-LIQUIDITY-PAYMENT', null
    );
    raise exception 'An expense payment spent a future-dated receipt';
  exception when check_violation then
    get stacked diagnostics error_message = message_text;
    if error_message not like 'Cash outflow exceeds the available account balance%' then
      raise;
    end if;
  end;
end;
$test$;

select 1 / case when count(*) = 0 then 1 else 0 end
from public.expense_payments where expense_id = :'no_liquidity_expense_id';
select 1 / case when count(*) = 1 and min(status) = 'approved' then 1 else 0 end
from public.expenses where id = :'no_liquidity_expense_id';

-- A refund dated today cannot consume a receipt dated tomorrow.
do $test$
declare error_message text;
begin
  begin
    insert into public.sales_refunds (
      organization_id, sales_document_id, amount_minor, currency, refund_date,
      method, recorded_by, account_id
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where notes = 'Future-only liquidity test'),
      1, 'XOF', current_date, 'bank_transfer', auth.uid(),
      (select id from public.cash_accounts where name = 'No liquidity test account')
    );
    raise exception 'A refund spent a future-dated receipt';
  exception when check_violation then
    get stacked diagnostics error_message = message_text;
    if error_message not like 'Cash outflow exceeds the available account balance%' then
      raise;
    end if;
  end;
end;
$test$;

-- Managers may use the controlled RPCs, but cannot bypass them with direct table writes.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  begin
    insert into public.cash_transfers (
      organization_id, source_account_id, destination_account_id,
      amount_minor, currency, transfer_date, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      1, 'XOF', current_date, auth.uid()
    );
    raise exception 'A manager directly inserted a cash transfer outside the controlled RPC';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.cash_movement_attributions (
      organization_id, source_type, source_id, account_id,
      currency, movement_date, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment', gen_random_uuid(),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      'XOF', current_date, auth.uid()
    );
    raise exception 'A manager directly inserted a historical attribution outside the controlled RPC';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Accounts and transfers are manager-only, immutable and cannot be deleted.
reset role;
do $test$
begin
  begin
    update public.cash_transfers set notes = 'tampered'
    where id = (select id from public.cash_transfers where reference = 'TREASURY-TRANSFER-001');
    raise exception 'Cash transfer unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.cash_transfers where reference = 'TREASURY-TRANSFER-001';
    raise exception 'Cash transfer unexpectedly deleted';
  exception when check_violation then null;
  end;
end;
$test$;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.cash_accounts where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.cash_unattributed_movements where organization_id = :'org_a';
do $test$
begin
  begin
    perform public.create_cash_account(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'Member forbidden account', 'cash', 'XOF', 0, current_date
    );
    raise exception 'A regular member unexpectedly created a cash account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.attribute_historical_cash_movement(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment',
      (select p.id from public.sales_payments p join public.sales_documents d on d.id = p.sales_document_id where d.notes = 'Pre-opening movement test'),
      (select id from public.cash_accounts where name = 'Historical reconciliation')
    );
    raise exception 'A regular member unexpectedly attributed a historical movement';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.archive_cash_account(:'org_a', :'cash_account_mobile_id');
do $test$
begin
  begin
    perform public.create_cash_transfer(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      100, 'XOF', current_date, null, null
    );
    raise exception 'Transfer to an archived account unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;


-- Contracts and obligations: tenant-scoped commitments, status history and evidence.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_contract_with_obligations(
  :'org_a',
  'Managed services agreement',
  'Burkina Digital Services',
  'service',
  'XOF',
  250000,
  current_date,
  current_date + 365,
  '10000000-0000-4000-8000-000000000001',
  'Contract integration test',
  jsonb_build_array(
    jsonb_build_object(
      'title', 'Initial delivery',
      'description', 'Deliver the first approved milestone',
      'obligation_type', 'deliverable',
      'due_date', current_date + 30,
      'amount_minor', '125000'
    ),
    jsonb_build_object(
      'title', 'Service review',
      'obligation_type', 'milestone',
      'due_date', current_date + 90
    )
  )
) as contract_test_id \gset

select public.create_contract_with_obligations(
  :'org_a',
  'Independent support agreement',
  'Sahel Operations',
  'service',
  'XOF',
  null,
  current_date,
  null,
  null,
  null,
  '[{"title":"External obligation","obligation_type":"deliverable"}]'::jsonb
) as contract_second_id \gset

select 1 / case when count(*) = 1
  and min(contract_number) = 'CTR-' || extract(year from current_date)::integer::text || '-00001'
  and min(status) = 'draft'
  then 1 else 0 end
from public.contracts where id = :'contract_test_id';

select 1 / case when count(*) = 1
  and min(contract_number) = 'CTR-' || extract(year from current_date)::integer::text || '-00002'
  then 1 else 0 end
from public.contracts where id = :'contract_second_id';

select 1 / case when count(*) = 2
  and count(*) filter (where responsible_user_id = '10000000-0000-4000-8000-000000000001') = 2
  and count(*) filter (where currency = 'XOF') = 1
  then 1 else 0 end
from public.contract_obligations where contract_id = :'contract_test_id';

-- Even an owner cannot approve their own submission. Give the organization a second active administrator first.
reset role;
update public.organization_memberships
set role = 'admin'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.request_contract_approval(:'org_a', :'contract_second_id', 'Self-approval must be rejected.') as self_approval_id \gset
do $test$
begin
  begin
    perform public.decide_contract_approval(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contract_approvals
       where contract_id = (select id from public.contracts where title = 'Independent support agreement')
         and status = 'pending'),
      'approved', null
    );
    raise exception 'The approval requester unexpectedly approved their own contract';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select public.cancel_contract_approval_request(:'org_a', :'self_approval_id');

-- A manager may request approval, but only a different owner/admin may decide it.
-- Restore the fixture role directly: governance-role changes are deliberately
-- excluded from the ordinary membership-management RPC.
reset role;
update public.organization_memberships
set role = 'manager'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.request_contract_approval(:'org_a', :'contract_test_id', 'Please review the delivery schedule.') as approval_test_id \gset
select public.request_contract_approval(:'org_a', :'contract_second_id', 'Please review this agreement.') as rejected_approval_id \gset

do $test$
begin
  begin
    perform public.change_contract_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      'active'
    );
    raise exception 'A manager bypassed the approval workflow';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.decide_contract_approval(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contract_approvals
       where contract_id = (select id from public.contracts where title = 'Managed services agreement')
         and status = 'pending'),
      'approved', null
    );
    raise exception 'A manager unexpectedly decided an approval';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.decide_contract_approval(:'org_a', :'approval_test_id', 'approved', 'Approved after review.');
select public.decide_contract_approval(:'org_a', :'rejected_approval_id', 'rejected', 'Commercial terms require revision.');

select 1 / case when
  (select status = 'active' from public.contracts where id = :'contract_test_id')
  and (select status = 'approved' from public.contract_approvals where id = :'approval_test_id')
  and (select status = 'draft' from public.contracts where id = :'contract_second_id')
  and (select status = 'rejected' from public.contract_approvals where id = :'rejected_approval_id')
then 1 else 0 end;

-- Approval requests and decisions generate recipient-scoped in-app notifications.
-- Each recipient checks their own rows; RLS intentionally hides the other member's history.
select 1 / case when count(*) = 2 then 1 else 0 end
from public.user_notifications
where user_id = '10000000-0000-4000-8000-000000000001'
  and notification_type = 'contract_approval';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
-- Includes the pending-approval alert from the earlier self-approval rejection fixture.
select 1 / case when count(*) = 3 then 1 else 0 end
from public.user_notifications
where user_id = '20000000-0000-4000-8000-000000000002'
  and notification_type = 'contract_approval';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- Scheduled obligation reminders: upcoming, due-today and escalating overdue cases.
-- Test fixture only: exercise escalation delivery to an administrator role.
reset role;
update public.organization_memberships
set role = 'admin'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';
update public.contract_obligations
set due_date = current_date + 7
where contract_id = :'contract_test_id' and title = 'Initial delivery';
update public.contract_obligations
set due_date = current_date - 7
where contract_id = :'contract_test_id' and title = 'Service review';
insert into public.contract_obligations(
  organization_id,contract_id,title,obligation_type,due_date,responsible_user_id,created_by
) values
  (:'org_a', :'contract_test_id','Three-day reminder','milestone',current_date + 3,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  (:'org_a', :'contract_test_id','Due today reminder','milestone',current_date,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  (:'org_a', :'contract_test_id','One-day overdue reminder','milestone',current_date - 1,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  (:'org_a', :'contract_test_id','Thirty-day escalation','milestone',current_date - 30,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');

set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select public.process_contract_obligation_reminders(current_date) as reminder_summary \gset
reset role;
select 1 / case when
  (:'reminder_summary'::jsonb ->> 'notifications_created')::integer = 8
  and (:'reminder_summary'::jsonb ->> 'obligations_processed')::integer = 6
  and (select count(*) = 6 from public.user_notifications
       where user_id = '10000000-0000-4000-8000-000000000001'
         and notification_type in ('obligation_reminder','obligation_escalation'))
  and (select count(*) = 2 from public.user_notifications
       where user_id = '20000000-0000-4000-8000-000000000002'
         and notification_type = 'obligation_escalation')
then 1 else 0 end;

-- A second run is idempotent; the same obligation/date/threshold never spams recipients.
set role service_role;
select public.process_contract_obligation_reminders(current_date) as repeated_reminder_summary \gset
reset role;
select 1 / case when
  (:'repeated_reminder_summary'::jsonb ->> 'notifications_created')::integer = 0
  and (select count(*) = 6 from public.user_notifications
       where user_id = '10000000-0000-4000-8000-000000000001'
         and notification_type in ('obligation_reminder','obligation_escalation'))
then 1 else 0 end;

-- The scheduled processor is not callable by a normal authenticated member.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
do $test$
begin
  begin
    perform public.process_contract_obligation_reminders(current_date);
    raise exception 'An authenticated user unexpectedly ran the reminder scheduler';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- RLS exposes only the current user's notifications; bulk acknowledgement is also scoped.
select 1 / case when
  (select count(*) = 0 from public.user_notifications
   where user_id = '10000000-0000-4000-8000-000000000001')
  and
  (select count(*) = 2 from public.user_notifications
   where notification_type = 'obligation_escalation')
then 1 else 0 end;
select public.mark_all_user_notifications_read(:'org_a');
select 1 / case when count(*) = 0 then 1 else 0 end
from public.user_notifications
where user_id = '20000000-0000-4000-8000-000000000002'
  and organization_id = :'org_a' and read_at is null;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.mark_user_notification_read((
  select id from public.user_notifications
  where user_id = '10000000-0000-4000-8000-000000000001'
    and notification_type = 'obligation_reminder'
  order by created_at limit 1
));
do $test$
begin
  begin
    update public.user_notifications
    set read_at = now() + interval '365 days'
    where user_id = '10000000-0000-4000-8000-000000000001'
      and notification_type = 'obligation_reminder';
    raise exception 'An authenticated user directly changed a notification read timestamp';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
do $test$
begin
  begin
    perform public.mark_user_notification_read((
      select id from public.user_notifications
      where user_id = '20000000-0000-4000-8000-000000000002'
        and notification_type = 'obligation_escalation'
      limit 1
    ));
    raise exception 'A user acknowledged another member notification';
  exception when no_data_found then null;
  end;
end;
$test$;

reset role;
do $test$
begin
  begin
    update public.user_notifications set title = 'Tampered notification'
    where id = (
      select id from public.user_notifications
      where user_id = '10000000-0000-4000-8000-000000000001'
      limit 1
    );
    raise exception 'Notification content was unexpectedly mutable';
  exception when check_violation then null;
  end;
  begin
    delete from public.user_notifications
    where user_id = '10000000-0000-4000-8000-000000000001';
    raise exception 'Notification history was unexpectedly deletable';
  exception when check_violation then null;
  end;
end;
$test$;

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
reset role;
update public.organization_memberships
set role = 'manager'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';

-- Do not create an approval request that no independent owner/admin can ever decide.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  begin
    perform public.request_contract_approval(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Independent support agreement'),
      'This must not become an orphaned request.'
    );
    raise exception 'A request was created without an independent active owner or administrator';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.request_contract_approval(:'org_a', :'contract_second_id', 'Resubmitted after revision.') as cancelled_approval_id \gset
select public.cancel_contract_approval_request(:'org_a', :'cancelled_approval_id');
select 1 / case when
  (select status = 'cancelled' from public.contract_approvals where id = :'cancelled_approval_id')
then 1 else 0 end;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'active');
select public.change_contract_obligation_status(
  :'org_a',
  (select id from public.contract_obligations where contract_id = :'contract_test_id' and title = 'Initial delivery'),
  'in_progress'
);
select public.change_contract_obligation_status(
  :'org_a',
  (select id from public.contract_obligations where contract_id = :'contract_test_id' and title = 'Initial delivery'),
  'fulfilled'
);
select public.add_contract_evidence(
  :'org_a',
  :'contract_test_id',
  (select id from public.contract_obligations where contract_id = :'contract_test_id' and title = 'Initial delivery'),
  'note',
  'Delivery receipt',
  'Signed delivery note reviewed by the organization manager'
) as contract_evidence_test_id \gset

select 1 / case when count(*) = 1
  and min(evidence_type) = 'note'
  then 1 else 0 end
from public.contract_evidence
where id = :'contract_evidence_test_id'
  and contract_id = :'contract_test_id';

select public.add_contract_evidence(
  :'org_a', :'contract_test_id', null,
  'document_reference', 'Supporting private document', :'document_id'
) as contract_document_evidence_id \gset
select 1 / case when count(*) = 1
  and bool_and(document_id = :'document_id'::uuid)
  and min(reference) = :'document_id'
  then 1 else 0 end
from public.contract_evidence
where id = :'contract_document_evidence_id'
  and organization_id = :'org_a';

-- psql variables are not expanded inside dollar-quoted PL/pgSQL blocks.
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.contract_id', :'contract_test_id', false);
select set_config('pactora.test.document_id', :'document_id', false);

-- A document that has been archived cannot be linked by a new evidence record.
update public.documents
set status = 'archived', archived_at = now()
where id = :'document_id' and organization_id = :'org_a';
do $test$
begin
  begin
    perform public.add_contract_evidence(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.contract_id')::uuid,
      null,
      'document_reference',
      'Archived private document',
      current_setting('pactora.test.document_id')
    );
    raise exception 'An archived private document was unexpectedly linked';
  exception when foreign_key_violation then null;
  end;
end;
$test$;

do $test$
begin
  begin
    perform public.add_contract_evidence(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      null, 'document_reference', 'Unknown private document',
      '30000000-0000-4000-8000-000000000099'
    );
    raise exception 'An unknown private document was unexpectedly linked';
  exception when foreign_key_violation then null;
  end;
end;
$test$;

select 1 / case when count(*) = 1
  and min(status) = 'fulfilled'
  and count(*) filter (where completed_by = '10000000-0000-4000-8000-000000000001') = 1
  and min(completed_at) is not null
  then 1 else 0 end
from public.contract_obligations
where contract_id = :'contract_test_id' and title = 'Initial delivery';

select 1 / case when count(*) = 9
  and count(*) filter (where event_type = 'evidence.added') = 2
  then 1 else 0 end
from public.contract_events where contract_id = :'contract_test_id';

do $test$
begin
  begin
    perform public.add_contract_evidence(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      (select id from public.contract_obligations where contract_id = (select id from public.contracts where title = 'Independent support agreement') limit 1),
      'note',
      'Cross-contract evidence',
      'This must be rejected'
    );
    raise exception 'Evidence from another contract was unexpectedly accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.change_contract_obligation_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contract_obligations where contract_id = (select id from public.contracts where title = 'Managed services agreement') and title = 'Initial delivery'),
      'open'
    );
    raise exception 'A fulfilled obligation was unexpectedly reopened';
  exception when check_violation then null;
  end;
end;
$test$;

-- A manager in one organization must not read another tenant's contracts.
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contracts where organization_id = :'org_b';

do $test$
begin
  begin
    perform public.change_contract_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      'completed'
    );
    raise exception 'A contract with an open obligation was unexpectedly completed';
  exception when check_violation then null;
  end;
end;
$test$;

-- Close every remaining open fixture through the audited lifecycle RPC before completing the contract.
select public.change_contract_obligation_status(:'org_a', o.id, 'waived')
from public.contract_obligations o
where o.contract_id = :'contract_test_id'
  and o.status in ('open','in_progress');
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contract_obligations
where contract_id = :'contract_test_id' and status in ('open','in_progress');
select public.change_contract_status(:'org_a', :'contract_test_id', 'completed');
reset role;
do $test$
begin
  begin
    perform public.change_contract_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'), 'active'
    );
    raise exception 'A completed contract was unexpectedly reopened';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.contract_events set details = '{}'::jsonb
    where contract_id = (select id from public.contracts where title = 'Managed services agreement');
    raise exception 'Contract event history unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.contract_events where contract_id = (select id from public.contracts where title = 'Managed services agreement');
    raise exception 'Contract event history unexpectedly deleted';
  exception when check_violation then null;
  end;
  begin
    update public.contract_approvals set decision_note = 'tampered'
    where contract_id = (select id from public.contracts where title = 'Independent support agreement')
      and status = 'cancelled';
    raise exception 'Contract approval history unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.contract_approvals
    where contract_id = (select id from public.contracts where title = 'Independent support agreement');
    raise exception 'Contract approval history unexpectedly deleted';
  exception when check_violation then null;
  end;
end;
$test$;

-- Suspended members immediately lose access to their notification history and acknowledgement RPC.
reset role;
select id as suspended_notification_id
from public.user_notifications
where user_id = '20000000-0000-4000-8000-000000000002'
  and notification_type = 'obligation_escalation'
limit 1 \gset
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'suspended');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.user_notifications where organization_id = :'org_a';
select set_config('test.notification_id', :'suspended_notification_id', false);
do $test$
begin
  begin
    perform public.mark_user_notification_read(current_setting('test.notification_id')::uuid);
    raise exception 'A suspended member acknowledged a notification';
  exception when no_data_found then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'active');

set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contracts where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contract_obligations where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contract_approvals where organization_id = :'org_a';
do $test$
begin
  begin
    perform public.create_contract_with_obligations(
      (select id from public.organizations where slug = 'pactora-test-org'), 'Forbidden contract', 'Unauthorized party', 'service',
      'XOF', null, current_date, null, null, null, '[]'::jsonb
    );
    raise exception 'A regular member unexpectedly created a contract';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Contract summary RPC returns exact organization-wide totals, uses the tenant timezone,
-- and cannot be used to enumerate another tenant's reporting data.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when (
  select s.total_contracts = (select count(*) from public.contracts c where c.organization_id = :'org_a')
     and s.active_contracts = (select count(*) from public.contracts c where c.organization_id = :'org_a' and c.status = 'active')
     and s.open_obligations = (select count(*) from public.contract_obligations o join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id where o.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress'))
     and s.due_soon_obligations = (select count(*) from public.contract_obligations o join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id where o.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress') and o.due_date between s.as_of_date and s.as_of_date + 7)
     and s.overdue_obligations = (select count(*) from public.contract_obligations o join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id where o.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress') and o.due_date < s.as_of_date)
  from public.get_contract_register_summary(:'org_a') s
) then 1 else 0 end;

select set_config('pactora.test.org_b', :'org_b', false);
-- A manager in org A cannot read the summary for unrelated org B.
do $test$
begin
  begin
    perform public.get_contract_register_summary(current_setting('pactora.test.org_b')::uuid);
    raise exception 'A manager unexpectedly read another tenant summary';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Priority obligations are organization-wide and must not depend on the visible register page.
select set_config('pactora.test.org_a', :'org_a', false);
select 1 / case when (
  select count(*) <= 8
     and coalesce(bool_and(p.due_date <= p.as_of_date + 7), true)
     and coalesce(bool_and(c.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress')), true)
  from public.get_contract_priority_obligations(:'org_a') p
  join public.contracts c on c.id = p.contract_id
  join public.contract_obligations o on o.id = p.obligation_id and o.contract_id = p.contract_id
) then 1 else 0 end;

do $test$
declare
  expected_ids uuid[];
  actual_ids uuid[];
begin
  select coalesce(array_agg(q.id order by q.id), array[]::uuid[]) into expected_ids
  from (
    select o.id
    from public.contract_obligations o
    join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id
    join public.organizations g on g.id = o.organization_id
    where o.organization_id = current_setting('pactora.test.org_a')::uuid
      and c.status = 'active' and o.status in ('open','in_progress')
      and o.due_date is not null
      and o.due_date <= (now() at time zone g.timezone)::date + 7
    order by o.due_date asc, o.created_at asc, o.id asc
    limit 8
  ) q;
  select coalesce(array_agg(p.obligation_id order by p.obligation_id), array[]::uuid[]) into actual_ids
  from public.get_contract_priority_obligations(current_setting('pactora.test.org_a')::uuid) p;
  if expected_ids is distinct from actual_ids then
    raise exception 'Contract priority RPC did not return the exact top-eight obligations';
  end if;
  begin
    perform public.get_contract_priority_obligations(current_setting('pactora.test.org_b')::uuid);
    raise exception 'A manager unexpectedly read another tenant priority queue';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Link-preview quota is atomic, user-scoped and unavailable for direct table access.
do $test$
declare
  attempt integer;
begin
  for attempt in 1..30 loop
    if not public.consume_link_preview_quota(30) then
      raise exception 'Link-preview quota was exhausted before request 30';
    end if;
  end loop;
  if public.consume_link_preview_quota(30) then
    raise exception 'Link-preview quota allowed request 31';
  end if;

  -- Image quota is independent: exhausting metadata requests does not block image requests.
  for attempt in 1..100 loop
    if not public.consume_link_preview_image_quota(100) then
      raise exception 'Image proxy quota was exhausted before request %', attempt;
    end if;
  end loop;
  if public.consume_link_preview_image_quota(100) then
    raise exception 'Image proxy quota allowed request 101';
  end if;

  begin
    perform 1 from public.link_preview_image_usage;
    raise exception 'Authenticated role unexpectedly read image proxy quota records';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.link_preview_cache;
    raise exception 'Authenticated role unexpectedly read the service-only link preview cache';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.link_preview_usage;
    raise exception 'Authenticated role unexpectedly read link preview quota records';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Link-preview retention deletes expired cache and old quota rows in bounded batches.
reset role;
insert into public.link_preview_cache (
  organization_id, url_hash, requested_url, final_url, title, description, site_name, fetched_at, expires_at
) values
  (:'org_a', repeat('a', 64), 'https://expired.example.test', 'https://expired.example.test', 'Expired', '', '', now() - interval '2 days', now() - interval '1 day'),
  (:'org_a', repeat('b', 64), 'https://fresh.example.test', 'https://fresh.example.test', 'Fresh', '', '', now(), now() + interval '1 day');

insert into public.link_preview_usage (user_id, period_start, request_count, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 120, 2, now()),
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 5, 3, now());

insert into public.link_preview_image_usage (user_id, period_start, request_count, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 120, 4, now()),
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 5, 5, now());

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
do $test$
begin
  begin
    perform public.cleanup_link_preview_data(100, 90, 100);
    raise exception 'Authenticated user unexpectedly ran link preview retention';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select 1 / case when cache_rows_deleted = 1 and usage_rows_deleted = 2 then 1 else 0 end
from public.cleanup_link_preview_data(100, 90, 100);

reset role;
select 1 / case when
  not exists (select 1 from public.link_preview_cache where url_hash = repeat('a', 64))
  and exists (select 1 from public.link_preview_cache where url_hash = repeat('b', 64))
  and not exists (
    select 1 from public.link_preview_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 120
  )
  and exists (
    select 1 from public.link_preview_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 5
  )
  and not exists (
    select 1 from public.link_preview_image_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 120
  )
  and exists (
    select 1 from public.link_preview_image_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 5
  )
then 1 else 0 end;


-- Single-flight link preview fetch locks are atomic, tenant-scoped and owner-released.
reset role;
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.org_b', :'org_b', false);
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
do $test$
declare
  first_owner uuid := '20000000-0000-4000-8000-000000000001';
  second_owner uuid := '20000000-0000-4000-8000-000000000002';
  test_hash text := repeat('c', 64);
begin
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, first_owner, 15) then
    raise exception 'First link preview fetch lock was not acquired';
  end if;
  if public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, second_owner, 15) then
    raise exception 'Concurrent duplicate link preview fetch lock was acquired';
  end if;
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_b')::uuid, test_hash, second_owner, 15) then
    raise exception 'A separate tenant could not acquire its own fetch lock';
  end if;
  if public.release_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, second_owner) then
    raise exception 'A non-owner released another request fetch lock';
  end if;
  if not public.release_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, first_owner) then
    raise exception 'Lock owner could not release its fetch lock';
  end if;
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, second_owner, 15) then
    raise exception 'Released link preview fetch lock could not be reacquired';
  end if;
  update public.link_preview_fetch_locks
  set lease_expires_at = now() - interval '1 second'
  where organization_id = current_setting('pactora.test.org_a')::uuid and url_hash = test_hash;
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, first_owner, 15) then
    raise exception 'Expired link preview fetch lease could not be recovered';
  end if;
  if exists (
    select 1 from public.link_preview_fetch_locks
    where organization_id = current_setting('pactora.test.org_a')::uuid and url_hash = test_hash and owner_token <> first_owner
  ) then
    raise exception 'Expired fetch lease was not reassigned to the new owner';
  end if;
end;
$test$;
reset role;

  and min(amount_minor) = 10000
  and min(currency) = 'XOF'
  and min(document_number) = (select document_number from public.sales_documents where id = :'invoice_id')
  and min(payer_name) = 'Commercial Test Customer'
  then 1 else 0 end
from public.payment_receipts
where sales_payment_id = (
  select id from public.sales_payments
  where sales_document_id = :'invoice_id' and amount_minor = 10000
  order by created_at limit 1
);

select id as receipt_replay_payment_id
from public.sales_payments
where sales_document_id = :'invoice_id' and amount_minor = 10000
order by created_at limit 1 \gset

-- A retry with the same source payment identity cannot issue a second receipt.
insert into public.sales_payments (
  id, organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  :'receipt_replay_payment_id',
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 10000, 'XOF', 'mobile_money', auth.uid()
) on conflict (id) do nothing;

select 1 / case when count(*) = 1 then 1 else 0 end
from public.payment_receipts where sales_payment_id = :'receipt_replay_payment_id';

-- Contact changes after payment cannot rewrite the immutable payer snapshot.
update public.business_contacts
set display_name = 'Renamed Customer After Payment'
where id = :'commercial_contact_id';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.payment_receipts
where sales_payment_id = :'receipt_replay_payment_id'
  and payer_name = 'Commercial Test Customer';

-- Reject a payment one minor unit above the outstanding balance.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'invoice' and issue_date = current_date),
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

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 20000, 'XOF', 'cash', auth.uid()
);
select 1 / case when count(*) = 1 and min(status) = 'paid' then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- Paid invoices cannot move backwards to sent.
do $test$
begin
  begin
    update public.sales_documents set status = 'sent'
    where document_type = 'invoice' and issue_date = current_date;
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
      (select id from public.sales_documents where document_type = 'quote' and status = 'accepted' and issue_date = current_date),
      1, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Quote payment unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- Convert an accepted quote once into a draft invoice, preserving its line values.
select public.convert_accepted_quote_to_invoice(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'quote_id',
  current_date,
  current_date + 30
) as converted_invoice_id \gset

select 1 / case when count(*) = 1
  and min(document_type) = 'invoice'
  and min(status) = 'draft'
  and min(source_document_id::text) = :'quote_id'
  and min(total_minor) = 30000
  and min(document_number) ~ '^FAC-[0-9]{4}-[0-9]{5}$'
  then 1 else 0 end
from public.sales_documents where id = :'converted_invoice_id';

select 1 / case when count(*) = 1
  and min(description) = 'Service A'
  and min(line_total_minor) = 30000
  then 1 else 0 end
from public.sales_document_lines where sales_document_id = :'converted_invoice_id';

-- A rejected quote remains historical and cannot be converted.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'quote', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Declined service","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as rejected_quote_id \gset
update public.sales_documents set status = 'sent' where id = :'rejected_quote_id';
update public.sales_documents set status = 'rejected' where id = :'rejected_quote_id';

do $test$
begin
  begin
    perform public.convert_accepted_quote_to_invoice(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'quote' and status = 'rejected' and issue_date = current_date),
      current_date,
      null
    );
    raise exception 'Rejected quote was unexpectedly converted';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- The source quote cannot be converted twice.
do $test$
begin
  begin
    perform public.convert_accepted_quote_to_invoice(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'quote' and status = 'accepted' and issue_date = current_date),
      current_date,
      null
    );
    raise exception 'Quote was converted more than once';
  exception when unique_violation then
    null;
  end;
end;
$test$;

-- A converted quote cannot be rejected or voided.
do $test$
begin
  begin
    update public.sales_documents set status = 'void'
    where document_type = 'quote' and status = 'accepted' and issue_date = current_date;
    raise exception 'Converted quote status unexpectedly changed';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- The source quote's commercial terms are frozen after conversion.
do $test$
begin
  begin
    update public.sales_documents set notes = 'Tampered after conversion'
    where document_type = 'quote' and status = 'accepted' and issue_date = current_date;
    raise exception 'Converted quote terms unexpectedly changed';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- Clients cannot alter database-calculated aggregate totals directly.
do $test$
begin
  begin
    update public.sales_documents set total_minor = 1
    where document_type = 'invoice' and issue_date = current_date;
    raise exception 'Direct aggregate total update unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

-- Audit events are visible only to organization administrators.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select 1 / case when count(*) = 4 then 1 else 0 end
from public.audit_logs
where action = 'sales_document.created'
  and entity_id in (:'quote_id', :'invoice_id', :'converted_invoice_id', :'rejected_quote_id')
  and metadata ->> 'document_number' ~ '^(DEV|FAC)-[0-9]{4}-[0-9]{5}$';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'sales_document.converted_from_quote'
  and entity_id = :'converted_invoice_id'
  and metadata ->> 'source_quote_id' = :'quote_id';


-- Credit notes reserve invoice value and are not negative cash payments.
select public.create_credit_note_from_invoice(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', current_date, 'Partial service credit',
  '[{"description":"Service adjustment","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as credit_note_id \gset

select 1 / case when count(*) = 1
  and min(document_type) = 'credit_note'
  and min(status) = 'draft'
  and min(credited_invoice_id::text) = :'invoice_id'
  and min(document_number) ~ '^AVO-[0-9]{4}-[0-9]{5}$'
  and min(total_minor) = 5000
  then 1 else 0 end
from public.sales_documents where id = :'credit_note_id';

-- The generic RPC cannot create an unlinked credit note.
do $test$
begin
  begin
    perform public.create_sales_document_with_lines(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null, 'AUTO', 'credit_note', 'XOF', current_date, null, null,
      '[{"description":"Unlinked credit","quantity":1,"unit_price_minor":1,"tax_rate":0}]'::jsonb
    );
    raise exception 'Unlinked credit note unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

-- Credit-note reservations cannot exceed the source invoice total.
do $test$
begin
  begin
    perform public.create_credit_note_from_invoice(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'), current_date, 'Excess credit',
      '[{"description":"Excess adjustment","quantity":1,"unit_price_minor":25001,"tax_rate":0}]'::jsonb
    );
    raise exception 'Over-credit unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

update public.sales_documents set status = 'sent' where id = :'credit_note_id';

insert into public.sales_refunds (
  organization_id, sales_document_id, credit_note_id,
  amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', :'credit_note_id', 4000, 'XOF', 'mobile_money', auth.uid()
);

select 1 / case when count(*) = 1 and sum(amount_minor) = 4000 then 1 else 0 end
from public.sales_refunds where sales_document_id = :'invoice_id';

-- Refunds allocated to a credit note cannot exceed that note's issued amount.
do $test$
begin
  begin
    insert into public.sales_refunds (
      organization_id, sales_document_id, credit_note_id,
      amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'), (select id from public.sales_documents where document_number = 'AVO-' || extract(year from current_date)::int || '-00001'), 1001, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Refund exceeded linked credit note amount';
  exception when check_violation then null;
  end;
end;
$test$;

-- Unallocated refunds still cannot exceed cash actually received.
do $test$
begin
  begin
    insert into public.sales_refunds (
      organization_id, sales_document_id, amount_minor,
      currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'), 26001, 'XOF', 'bank_transfer', auth.uid()
    );
    raise exception 'Refund exceeded received cash';
  exception when check_violation then null;
  end;
end;
$test$;

-- Refund ledger rows are append-only.
do $test$
begin
  begin
    update public.sales_refunds set notes = 'tampered'
    where sales_document_id = (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001');
    raise exception 'Refund update unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A credit note with a recorded cash refund cannot be voided retroactively.
do $test$
begin
  begin
    update public.sales_documents set status = 'void'
    where document_type = 'credit_note'
      and credited_invoice_id = (
        select id from public.sales_documents
        where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'
      );
    raise exception 'Refunded credit note unexpectedly voided';
  exception when check_violation then null;
  end;
end;
$test$;

select 1 / case when count(*) = 1 and min(status) = 'sent' then 1 else 0 end
from public.sales_documents
where document_type = 'credit_note'
  and credited_invoice_id = (
    select id from public.sales_documents
    where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'
  );


-- Issued credit notes reduce the amount that can still be collected on an invoice.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  null, 'AUTO', 'invoice', 'XOF', current_date, null, 'Net receivable test',
  '[{"description":"Net balance invoice","quantity":1,"unit_price_minor":25000,"tax_rate":0}]'::jsonb
) as net_invoice_id \gset

update public.sales_documents set status = 'sent'
where id = :'net_invoice_id';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', 10000, 'XOF', current_date, 'cash', auth.uid()
);

select public.create_credit_note_from_invoice(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', current_date, 'Issued credit changes receivable',
  '[{"description":"Credit adjustment","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as net_credit_note_id \gset

update public.sales_documents set status = 'sent'
where id = :'net_credit_note_id';

-- The remaining net receivable is 10,000 XOF; a 10,001 XOF payment must fail.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency,
      payment_date, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where notes = 'Net receivable test' and document_type = 'invoice'),
      10001, 'XOF', current_date, 'cash', auth.uid()
    );
    raise exception 'Payment exceeded the net receivable after an issued credit note';
  exception when check_violation then null;
  end;
end;
$test$;


-- Reconciliation follows the net receivable, not the gross invoice total.
-- After 10,000 XOF cash and a 5,000 XOF issued credit on a 25,000 XOF
-- invoice, the remaining 10,000 XOF payment settles the invoice.
select 1 / case when count(*) = 1 and min(status) = 'partially_paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', 10000, 'XOF', current_date, 'cash', auth.uid()
);

select 1 / case when count(*) = 1 and min(status) = 'paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';

-- A 1,000 XOF refund reopens the settled invoice to partially_paid.
insert into public.sales_refunds (
  organization_id, sales_document_id, credit_note_id,
  amount_minor, currency, refund_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', :'net_credit_note_id',
  1000, 'XOF', current_date, 'mobile_money', auth.uid()
);

select 1 / case when count(*) = 1 and min(status) = 'partially_paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';

-- A further 1,000 XOF payment settles the reopened invoice again.
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', 1000, 'XOF', current_date, 'cash', auth.uid()
);

select 1 / case when count(*) = 1 and min(status) = 'paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';


-- Expense management: supplier validation, approval separation and outgoing cash ledger.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

insert into public.business_contacts (organization_id, kind, display_name, created_by)
values ((select id from public.organizations where slug = 'pactora-test-org'),
        'supplier', 'PACTORA Test Supplier', auth.uid())
returning id as expense_supplier_id \gset

select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Office supplies purchase',
  current_date,
  current_date + 14,
  'XOF',
  'Outgoing payment integration test',
  '[{"description":"Paper and stationery","quantity":2,"unit_price_minor":5000,"tax_rate":0},{"description":"Printer ink","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as expense_id \gset

select 1 / case when count(*) = 1
  and min(expense_number) like 'DEP-%'
  and char_length(min(expense_number)) = 14
  and min(status) = 'draft'
  and min(subtotal_minor) = 15000
  and min(tax_minor) = 0
  and min(total_minor) = 15000
  then 1 else 0 end
from public.expenses where id = :'expense_id';

-- A member may prepare an expense but cannot approve it or move money.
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

do $test$
begin
  begin
    perform public.approve_expense(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'Office supplies purchase')
    );
    raise exception 'A member unexpectedly approved an expense';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_expense_payment(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'Office supplies purchase'),
      1, current_date, 'cash', null, null
    );
    raise exception 'A member unexpectedly recorded an outgoing payment';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_id'
);

select 1 / case when count(*) = 1 and min(status) = 'approved'
  and min(approved_by::text) = '10000000-0000-4000-8000-000000000001'
  then 1 else 0 end
from public.expenses where id = :'expense_id';

-- Direct table writes must be denied; privileged status transitions are covered by RPC tests.
reset role;
do $test$
begin
  begin
    update public.expenses set status = 'partially_paid'
    where description = 'Office supplies purchase';
    raise exception 'Unpaid expense was marked partially_paid without a ledger entry';
  exception when check_violation or insufficient_privilege then null;
  end;
  begin
    update public.expenses set status = 'paid'
    where description = 'Office supplies purchase';
    raise exception 'Unpaid expense was marked paid without a ledger entry';
  exception when check_violation or insufficient_privilege then null;
  end;
end;
$test$;
set role authenticated;

-- Approved financial terms cannot be changed through the authenticated SQL session.
reset role;
do $test$
begin
  begin
    update public.expenses set total_minor = 1
    where id = (select id from public.expenses where description = 'Office supplies purchase');
    raise exception 'Approved expense total unexpectedly changed';
  exception when check_violation or insufficient_privilege then null;
  end;
end;
$test$;

-- The authenticated manager cannot record an outgoing overpayment.
set role authenticated;
do $test$
begin
  begin
    perform public.record_expense_payment(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'Office supplies purchase'),
      15001, current_date, 'cash', null, null
    );
    raise exception 'Outgoing overpayment unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

select public.record_expense_payment(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_id', 5000, current_date, 'mobile_money', 'EXP-PAY-001', 'First instalment'
) as expense_payment_one \gset

select 1 / case when count(*) = 1 and min(status) = 'partially_paid'
  then 1 else 0 end
from public.expenses where id = :'expense_id';

select public.record_expense_payment(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_id', 10000, current_date, 'bank_transfer', 'EXP-PAY-002', 'Final instalment'
) as expense_payment_two \gset

select 1 / case when count(*) = 1 and min(status) = 'paid'
  then 1 else 0 end
from public.expenses where id = :'expense_id';

select 1 / case when count(*) = 2 and sum(amount_minor) = 15000
  then 1 else 0 end
from public.expense_payments where expense_id = :'expense_id';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'expense.created' and entity_id = :'expense_id';

select 1 / case when count(*) = 2 then 1 else 0 end
from public.audit_logs
where action = 'expense.payment_recorded' and entity_id in (:'expense_payment_one', :'expense_payment_two');

-- The outgoing-payment ledger is immutable even if a privileged SQL path is used.
reset role;
do $test$
begin
  begin
    update public.expense_payments set notes = 'tampered'
    where id = (select id from public.expense_payments where expense_id = (select id from public.expenses where description = 'Office supplies purchase') limit 1);
    raise exception 'Outgoing payment update unexpectedly succeeded';
  exception when check_violation or insufficient_privilege then null;
  end;
  begin
    delete from public.expense_payments
    where id = (select id from public.expense_payments where expense_id = (select id from public.expenses where description = 'Office supplies purchase') limit 1);
    raise exception 'Outgoing payment deletion unexpectedly succeeded';
  exception when check_violation or insufficient_privilege then null;
  end;
end;
$test$;

-- Voiding an approved but unpaid expense clears approval metadata atomically.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Approved expense voiding test',
  current_date,
  null,
  'XOF',
  null,
  '[{"description":"Unused order","quantity":1,"unit_price_minor":2500,"tax_rate":0}]'::jsonb
) as void_expense_id \gset
select public.approve_expense(:'org_a', :'void_expense_id');
reset role;
update public.expenses set status = 'void' where id = :'void_expense_id';
select 1 / case when count(*) = 1
  and min(status) = 'void'
  and bool_and(approved_by is null)
  and bool_and(approved_at is null)
  then 1 else 0 end
from public.expenses where id = :'void_expense_id';

-- An unrelated organization cannot see the expense through RLS.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.expenses where id = :'expense_id';

\echo 'Database integration assertions passed.'


-- Expense budget lifecycle: editable draft, manager activation, immutable allocations,
-- and separate committed-obligation versus cash-paid reporting.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- A second approved expense is only partially paid. Budget reporting must not
-- confuse the full committed amount with the smaller cash payment.
select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Partially paid supplies',
  current_date,
  current_date + 7,
  'XOF',
  null,
  '[{"description":"Packaging materials","quantity":1,"unit_price_minor":10000,"tax_rate":0}]'::jsonb
) as budget_partial_expense_id \gset
select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'budget_partial_expense_id'
);
select public.record_expense_payment(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'budget_partial_expense_id', 4000, current_date, 'cash', null, null
);

select public.save_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  null,
  'Operating budget test',
  current_date,
  current_date,
  'XOF',
  '[{"category":"supplies","amount_minor":30000}]'::jsonb
) as expense_budget_id \gset

select public.save_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_budget_id',
  'Operating budget revised',
  current_date,
  current_date,
  'XOF',
  '[{"category":"supplies","amount_minor":30000}]'::jsonb
);

select 1 / case when count(*) = 1
  and min(name) = 'Operating budget revised'
  and min(status) = 'draft'
  then 1 else 0 end
from public.expense_budgets where id = :'expense_budget_id';

select public.activate_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_budget_id'
);

select 1 / case when count(*) = 1
  and min(budget_status) = 'active'
  and min(budgeted_minor) = 30000
  and min(committed_minor) = 25000
  and min(paid_cash_minor) = 19000
  and min(remaining_minor) = 5000
  then 1 else 0 end
from public.expense_budget_performance
where budget_id = :'expense_budget_id' and category = 'supplies';

-- A regular member cannot create a budget, even with a valid payload.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
do $test$
begin
  begin
    perform public.save_expense_budget(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null, 'Member budget attempt', current_date, current_date + 1,
      'XOF', '[{"category":"supplies","amount_minor":1000}]'::jsonb
    );
    raise exception 'A regular member unexpectedly created a budget';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- An active budget cannot be edited through its RPC.
do $test$
begin
  begin
    perform public.save_expense_budget(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expense_budgets where name = 'Operating budget revised'),
      'Attempted active budget edit',
      current_date,
      current_date,
      'XOF',
      '[{"category":"supplies","amount_minor":1}]'::jsonb
    );
    raise exception 'Active budget unexpectedly accepted an edit';
  exception when no_data_found then null;
  end;
end;
$test$;

-- A second active budget cannot overlap the same organization's currency period.
select public.save_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  null,
  'Overlapping budget test',
  current_date - 1,
  current_date,
  'XOF',
  '[{"category":"supplies","amount_minor":1000}]'::jsonb
) as overlapping_budget_id \gset

do $test$
begin
  begin
    perform public.activate_expense_budget(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expense_budgets where name = 'Overlapping budget test')
    );
    raise exception 'Overlapping active budget unexpectedly activated';
  exception when check_violation then null;
  end;
end;
$test$;

-- Even a privileged SQL path cannot mutate allocations after activation.
reset role;
do $test$
begin
  begin
    update public.expense_budget_lines
    set amount_minor = 1
    where budget_id = (select id from public.expense_budgets where name = 'Operating budget revised');
    raise exception 'Active budget allocation unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    update public.expense_budget_lines
    set budget_id = (select id from public.expense_budgets where name = 'Overlapping budget test')
    where budget_id = (select id from public.expense_budgets where name = 'Operating budget revised');
    raise exception 'An active allocation unexpectedly moved to another budget';
  exception when check_violation then null;
  end;
end;
$test$;

-- A different organization member cannot see this budget performance row.
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.expense_budget_performance where budget_id = :'expense_budget_id';


-- Treasury: attributed receipts, refunds, supplier payments and internal transfers
-- must derive account balances without duplicating the underlying financial ledgers.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Main cash desk', 'cash', 'XOF', 5000, current_date
) as cash_account_main_id \gset
select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Mobile wallet', 'mobile_money', 'XOF', 1000, current_date
) as cash_account_mobile_id \gset

-- A fresh issued invoice receives a partially refunded, account-attributed receipt.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Treasury receipt test","quantity":1,"unit_price_minor":10000,"tax_rate":0}]'::jsonb
) as treasury_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'treasury_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_invoice_id', 7500, 'XOF', current_date,
  'mobile_money', auth.uid(), :'cash_account_main_id'
);
insert into public.sales_refunds (
  organization_id, sales_document_id, amount_minor, currency, refund_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_invoice_id', 1000, 'XOF', current_date,
  'cash', auth.uid(), :'cash_account_main_id'
);

-- A supplier payment uses the account-aware RPC; the legacy RPC remains available
-- for historical or not-yet-attributed cash movements.
select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Treasury attributed expense',
  current_date,
  current_date + 7,
  'XOF',
  null,
  '[{"description":"Treasury test supply","quantity":1,"unit_price_minor":2000,"tax_rate":0}]'::jsonb
) as treasury_expense_id \gset
select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_expense_id'
);
select public.record_expense_payment_with_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_expense_id', 2000, current_date, 'bank_transfer',
  :'cash_account_main_id', 'TREASURY-EXP-001', null
) as treasury_expense_payment_id \gset

select public.create_cash_transfer(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'cash_account_main_id', :'cash_account_mobile_id',
  1500, 'XOF', current_date, 'TREASURY-TRANSFER-001', null
) as treasury_transfer_id \gset

select 1 / case when count(*) = 1
  and min(balance_minor) = 8000
  and min(movement_total_minor) = 3000
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_main_id';

select 1 / case when count(*) = 1
  and min(balance_minor) = 2500
  and min(movement_total_minor) = 1500
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_mobile_id';

-- The transfer changes the distribution between accounts, never the organization's
-- aggregate cash position. Legacy, unattributed rows are intentionally excluded.
select 1 / case when sum(balance_minor) = 10500
  then 1 else 0 end
from public.cash_account_balances
where organization_id = (select id from public.organizations where slug = 'pactora-test-org')
  and currency = 'XOF';

select 1 / case when count(*) = 4
  and sum(case when direction = 'in' then amount_minor else -amount_minor end) = 3000
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_main_id';

select 1 / case when count(*) = 1
  and min(movement_type) = 'transfer_in'
  and min(direction) = 'in'
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_mobile_id';

select 1 / case when count(*) = 2 then 1 else 0 end
from public.audit_logs
where action = 'cash_account.created'
  and entity_id in (:'cash_account_main_id', :'cash_account_mobile_id');
select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'cash_transfer.recorded' and entity_id = :'treasury_transfer_id';

-- Reconcile a legacy payment without mutating its immutable source row.
select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Historical reconciliation', 'bank', 'XOF', 0, current_date
) as cash_account_historical_id \gset
select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'cash_account.created'
  and entity_id = :'cash_account_historical_id';

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Legacy receipt attribution test',
  '[{"description":"Legacy receipt attribution test","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as historical_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'historical_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'historical_invoice_id', 600, 'XOF', current_date,
  'bank_transfer', auth.uid()
);

select public.attribute_historical_cash_movement(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'sales_payment',
  (select id from public.sales_payments where sales_document_id = :'historical_invoice_id'),
  :'cash_account_historical_id'
) as historical_attribution_id \gset

select 1 / case when count(*) = 1 and min(balance_minor) = 600
  and min(movement_total_minor) = 600
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_historical_id';

select 1 / case when count(*) = 1 and min(direction) = 'in'
  and min(amount_minor) = 600
  and min(source_type) = 'sales_payment'
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_historical_id';

-- The source payment remains unmodified; the attribution is a separate audit event.
select 1 / case when count(*) = 1 and bool_and(account_id is null)
  then 1 else 0 end
from public.sales_payments
where sales_document_id = :'historical_invoice_id';
select 1 / case when count(*) = 1
  and min(metadata ->> 'source_type') = 'sales_payment'
  and min(metadata ->> 'account_id') = :'cash_account_historical_id'
  then 1 else 0 end
from public.audit_logs
where action = 'cash_movement.attributed'
  and entity_id = :'historical_attribution_id';

do $test$
begin
  begin
    perform public.attribute_historical_cash_movement(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment',
      (select p.id from public.sales_payments p join public.sales_documents d on d.id = p.sales_document_id where d.notes = 'Legacy receipt attribution test'),
      (select id from public.cash_accounts where name = 'Historical reconciliation')
    );
    raise exception 'A historical movement was attributed twice';
  exception when unique_violation then null;
  end;
end;
$test$;

-- A source movement dated before the account's opening date cannot be assigned.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date - 1, current_date + 14, 'Pre-opening movement test',
  '[{"description":"Pre-opening movement test","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as preopening_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'preopening_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'preopening_invoice_id', 100, 'XOF', current_date - 1,
  'bank_transfer', auth.uid()
);
do $test$
begin
  begin
    perform public.attribute_historical_cash_movement(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment',
      (select p.id from public.sales_payments p join public.sales_documents d on d.id = p.sales_document_id where d.notes = 'Pre-opening movement test'),
      (select id from public.cash_accounts where name = 'Historical reconciliation')
    );
    raise exception 'A pre-opening movement was unexpectedly attributed';
  exception when check_violation then null;
  end;
end;
$test$;

-- The successfully attributed source disappears from the queue; the rejected
-- pre-opening movement remains visible to managers for a later valid decision.
select 1 / case when count(*) = 0 then 1 else 0 end
from public.cash_unattributed_movements
where source_id = (select p.id from public.sales_payments p
  join public.sales_documents d on d.id = p.sales_document_id
  where d.notes = 'Legacy receipt attribution test');
select 1 / case when count(*) = 1 and min(source_type) = 'sales_payment'
  then 1 else 0 end
from public.cash_unattributed_movements
where source_id = (select p.id from public.sales_payments p
  join public.sales_documents d on d.id = p.sales_document_id
  where d.notes = 'Pre-opening movement test');

select 1 / case when count(*) = 1
  and min(metadata ->> 'account_id') = :'cash_account_main_id'
  then 1 else 0 end
from public.audit_logs
where action = 'payment.recorded'
  and entity_id = (select id from public.sales_payments where sales_document_id = :'treasury_invoice_id');

select 1 / case when count(*) = 1
  and min(metadata ->> 'account_id') = :'cash_account_main_id'
  then 1 else 0 end
from public.audit_logs
where action = 'refund.recorded'
  and entity_id = (select id from public.sales_refunds where sales_document_id = :'treasury_invoice_id');

select 1 / case when count(*) = 1
  and min(metadata ->> 'account_id') = :'cash_account_main_id'
  then 1 else 0 end
from public.audit_logs
where action = 'expense.payment_recorded' and entity_id = :'treasury_expense_payment_id';

-- A future-dated receipt must not fund a transfer dated today.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Future-dated receipt test',
  '[{"description":"Future receipt must not fund past transfer","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as future_receipt_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'future_receipt_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'future_receipt_invoice_id', 5000, 'XOF', current_date + 1,
  'bank_transfer', auth.uid(), :'cash_account_main_id'
);

-- A future receipt stays in the activity journal but is excluded from today's balance.
select 1 / case when count(*) = 1
  and min(balance_minor) = 8000
  and min(movement_total_minor) = 3000
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_main_id';

select 1 / case when count(*) = 1
  and min(movement_date) = current_date + 1
  and min(amount_minor) = 5000
  and min(direction) = 'in'
  and min(movement_type) = 'receipt'
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_main_id'
  and movement_id = (select id from public.sales_payments
    where sales_document_id = :'future_receipt_invoice_id');

-- Internal transfers cannot create an overdraft or consume a future-dated receipt.
do $test$
declare error_message text;
begin
  begin
    perform public.create_cash_transfer(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      8001, 'XOF', current_date, 'OVERDRAFT-PROBE', null
    );
    raise exception 'A transfer exceeding the available source balance unexpectedly succeeded';
  exception when check_violation then
    get stacked diagnostics error_message = message_text;
    if error_message <> 'Transfer exceeds the available source balance on the transfer date' then
      raise;
    end if;
  end;
  begin
    perform public.create_cash_transfer(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      100, 'XOF', current_date + 1, 'FUTURE-TRANSFER-PROBE', null
    );
    raise exception 'A future-dated posted transfer unexpectedly succeeded';
  exception when invalid_parameter_value then
    get stacked diagnostics error_message = message_text;
    if error_message <> 'A posted cash transfer cannot have a future value date' then
      raise;
    end if;
  end;
end;
$test$;

-- Outgoing movements cannot spend a future-dated receipt or overdraw an account.
select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'No liquidity test account', 'bank', 'XOF', 0, current_date
) as cash_account_no_liquidity_id \gset

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Future-only liquidity test',
  '[{"description":"Future-only liquidity","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as future_only_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'future_only_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'future_only_invoice_id', 5000, 'XOF', current_date + 1,
  'bank_transfer', auth.uid(), :'cash_account_no_liquidity_id'
);

select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id', 'supplies', 'No-liquidity expense',
  current_date, current_date + 7, 'XOF', null,
  '[{"description":"Attempted overdraft","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as no_liquidity_expense_id \gset
select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'no_liquidity_expense_id'
);

do $test$
declare error_message text;
begin
  begin
    perform public.record_expense_payment_with_account(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'No-liquidity expense' order by created_at desc limit 1),
      1, current_date, 'bank_transfer',
      (select id from public.cash_accounts where name = 'No liquidity test account'),
      'NO-LIQUIDITY-PAYMENT', null
    );
    raise exception 'An expense payment spent a future-dated receipt';
  exception when check_violation then
    get stacked diagnostics error_message = message_text;
    if error_message not like 'Cash outflow exceeds the available account balance%' then
      raise;
    end if;
  end;
end;
$test$;

select 1 / case when count(*) = 0 then 1 else 0 end
from public.expense_payments where expense_id = :'no_liquidity_expense_id';
select 1 / case when count(*) = 1 and min(status) = 'approved' then 1 else 0 end
from public.expenses where id = :'no_liquidity_expense_id';

-- A refund dated today cannot consume a receipt dated tomorrow.
do $test$
declare error_message text;
begin
  begin
    insert into public.sales_refunds (
      organization_id, sales_document_id, amount_minor, currency, refund_date,
      method, recorded_by, account_id
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where notes = 'Future-only liquidity test'),
      1, 'XOF', current_date, 'bank_transfer', auth.uid(),
      (select id from public.cash_accounts where name = 'No liquidity test account')
    );
    raise exception 'A refund spent a future-dated receipt';
  exception when check_violation then
    get stacked diagnostics error_message = message_text;
    if error_message not like 'Cash outflow exceeds the available account balance%' then
      raise;
    end if;
  end;
end;
$test$;

-- Managers may use the controlled RPCs, but cannot bypass them with direct table writes.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  begin
    insert into public.cash_transfers (
      organization_id, source_account_id, destination_account_id,
      amount_minor, currency, transfer_date, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      1, 'XOF', current_date, auth.uid()
    );
    raise exception 'A manager directly inserted a cash transfer outside the controlled RPC';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.cash_movement_attributions (
      organization_id, source_type, source_id, account_id,
      currency, movement_date, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment', gen_random_uuid(),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      'XOF', current_date, auth.uid()
    );
    raise exception 'A manager directly inserted a historical attribution outside the controlled RPC';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Accounts and transfers are manager-only, immutable and cannot be deleted.
reset role;
do $test$
begin
  begin
    update public.cash_transfers set notes = 'tampered'
    where id = (select id from public.cash_transfers where reference = 'TREASURY-TRANSFER-001');
    raise exception 'Cash transfer unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.cash_transfers where reference = 'TREASURY-TRANSFER-001';
    raise exception 'Cash transfer unexpectedly deleted';
  exception when check_violation then null;
  end;
end;
$test$;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.cash_accounts where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.cash_unattributed_movements where organization_id = :'org_a';
do $test$
begin
  begin
    perform public.create_cash_account(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'Member forbidden account', 'cash', 'XOF', 0, current_date
    );
    raise exception 'A regular member unexpectedly created a cash account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.attribute_historical_cash_movement(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment',
      (select p.id from public.sales_payments p join public.sales_documents d on d.id = p.sales_document_id where d.notes = 'Pre-opening movement test'),
      (select id from public.cash_accounts where name = 'Historical reconciliation')
    );
    raise exception 'A regular member unexpectedly attributed a historical movement';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.archive_cash_account(:'org_a', :'cash_account_mobile_id');
do $test$
begin
  begin
    perform public.create_cash_transfer(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      100, 'XOF', current_date, null, null
    );
    raise exception 'Transfer to an archived account unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;


-- Contracts and obligations: tenant-scoped commitments, status history and evidence.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_contract_with_obligations(
  :'org_a',
  'Managed services agreement',
  'Burkina Digital Services',
  'service',
  'XOF',
  250000,
  current_date,
  current_date + 365,
  '10000000-0000-4000-8000-000000000001',
  'Contract integration test',
  jsonb_build_array(
    jsonb_build_object(
      'title', 'Initial delivery',
      'description', 'Deliver the first approved milestone',
      'obligation_type', 'deliverable',
      'due_date', current_date + 30,
      'amount_minor', '125000'
    ),
    jsonb_build_object(
      'title', 'Service review',
      'obligation_type', 'milestone',
      'due_date', current_date + 90
    )
  )
) as contract_test_id \gset

select public.create_contract_with_obligations(
  :'org_a',
  'Independent support agreement',
  'Sahel Operations',
  'service',
  'XOF',
  null,
  current_date,
  null,
  null,
  null,
  '[{"title":"External obligation","obligation_type":"deliverable"}]'::jsonb
) as contract_second_id \gset

select 1 / case when count(*) = 1
  and min(contract_number) = 'CTR-' || extract(year from current_date)::integer::text || '-00001'
  and min(status) = 'draft'
  then 1 else 0 end
from public.contracts where id = :'contract_test_id';

select 1 / case when count(*) = 1
  and min(contract_number) = 'CTR-' || extract(year from current_date)::integer::text || '-00002'
  then 1 else 0 end
from public.contracts where id = :'contract_second_id';

select 1 / case when count(*) = 2
  and count(*) filter (where responsible_user_id = '10000000-0000-4000-8000-000000000001') = 2
  and count(*) filter (where currency = 'XOF') = 1
  then 1 else 0 end
from public.contract_obligations where contract_id = :'contract_test_id';

-- Even an owner cannot approve their own submission. Give the organization a second active administrator first.
reset role;
update public.organization_memberships
set role = 'admin'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.request_contract_approval(:'org_a', :'contract_second_id', 'Self-approval must be rejected.') as self_approval_id \gset
do $test$
begin
  begin
    perform public.decide_contract_approval(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contract_approvals
       where contract_id = (select id from public.contracts where title = 'Independent support agreement')
         and status = 'pending'),
      'approved', null
    );
    raise exception 'The approval requester unexpectedly approved their own contract';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select public.cancel_contract_approval_request(:'org_a', :'self_approval_id');

-- A manager may request approval, but only a different owner/admin may decide it.
-- Restore the fixture role directly: governance-role changes are deliberately
-- excluded from the ordinary membership-management RPC.
reset role;
update public.organization_memberships
set role = 'manager'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.request_contract_approval(:'org_a', :'contract_test_id', 'Please review the delivery schedule.') as approval_test_id \gset
select public.request_contract_approval(:'org_a', :'contract_second_id', 'Please review this agreement.') as rejected_approval_id \gset

do $test$
begin
  begin
    perform public.change_contract_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      'active'
    );
    raise exception 'A manager bypassed the approval workflow';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.decide_contract_approval(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contract_approvals
       where contract_id = (select id from public.contracts where title = 'Managed services agreement')
         and status = 'pending'),
      'approved', null
    );
    raise exception 'A manager unexpectedly decided an approval';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.decide_contract_approval(:'org_a', :'approval_test_id', 'approved', 'Approved after review.');
select public.decide_contract_approval(:'org_a', :'rejected_approval_id', 'rejected', 'Commercial terms require revision.');

select 1 / case when
  (select status = 'active' from public.contracts where id = :'contract_test_id')
  and (select status = 'approved' from public.contract_approvals where id = :'approval_test_id')
  and (select status = 'draft' from public.contracts where id = :'contract_second_id')
  and (select status = 'rejected' from public.contract_approvals where id = :'rejected_approval_id')
then 1 else 0 end;

-- Approval requests and decisions generate recipient-scoped in-app notifications.
-- Each recipient checks their own rows; RLS intentionally hides the other member's history.
select 1 / case when count(*) = 2 then 1 else 0 end
from public.user_notifications
where user_id = '10000000-0000-4000-8000-000000000001'
  and notification_type = 'contract_approval';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
-- Includes the pending-approval alert from the earlier self-approval rejection fixture.
select 1 / case when count(*) = 3 then 1 else 0 end
from public.user_notifications
where user_id = '20000000-0000-4000-8000-000000000002'
  and notification_type = 'contract_approval';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- Scheduled obligation reminders: upcoming, due-today and escalating overdue cases.
-- Test fixture only: exercise escalation delivery to an administrator role.
reset role;
update public.organization_memberships
set role = 'admin'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';
update public.contract_obligations
set due_date = current_date + 7
where contract_id = :'contract_test_id' and title = 'Initial delivery';
update public.contract_obligations
set due_date = current_date - 7
where contract_id = :'contract_test_id' and title = 'Service review';
insert into public.contract_obligations(
  organization_id,contract_id,title,obligation_type,due_date,responsible_user_id,created_by
) values
  (:'org_a', :'contract_test_id','Three-day reminder','milestone',current_date + 3,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  (:'org_a', :'contract_test_id','Due today reminder','milestone',current_date,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  (:'org_a', :'contract_test_id','One-day overdue reminder','milestone',current_date - 1,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  (:'org_a', :'contract_test_id','Thirty-day escalation','milestone',current_date - 30,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');

set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select public.process_contract_obligation_reminders(current_date) as reminder_summary \gset
reset role;
select 1 / case when
  (:'reminder_summary'::jsonb ->> 'notifications_created')::integer = 8
  and (:'reminder_summary'::jsonb ->> 'obligations_processed')::integer = 6
  and (select count(*) = 6 from public.user_notifications
       where user_id = '10000000-0000-4000-8000-000000000001'
         and notification_type in ('obligation_reminder','obligation_escalation'))
  and (select count(*) = 2 from public.user_notifications
       where user_id = '20000000-0000-4000-8000-000000000002'
         and notification_type = 'obligation_escalation')
then 1 else 0 end;

-- A second run is idempotent; the same obligation/date/threshold never spams recipients.
set role service_role;
select public.process_contract_obligation_reminders(current_date) as repeated_reminder_summary \gset
reset role;
select 1 / case when
  (:'repeated_reminder_summary'::jsonb ->> 'notifications_created')::integer = 0
  and (select count(*) = 6 from public.user_notifications
       where user_id = '10000000-0000-4000-8000-000000000001'
         and notification_type in ('obligation_reminder','obligation_escalation'))
then 1 else 0 end;

-- The scheduled processor is not callable by a normal authenticated member.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
do $test$
begin
  begin
    perform public.process_contract_obligation_reminders(current_date);
    raise exception 'An authenticated user unexpectedly ran the reminder scheduler';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- RLS exposes only the current user's notifications; bulk acknowledgement is also scoped.
select 1 / case when
  (select count(*) = 0 from public.user_notifications
   where user_id = '10000000-0000-4000-8000-000000000001')
  and
  (select count(*) = 2 from public.user_notifications
   where notification_type = 'obligation_escalation')
then 1 else 0 end;
select public.mark_all_user_notifications_read(:'org_a');
select 1 / case when count(*) = 0 then 1 else 0 end
from public.user_notifications
where user_id = '20000000-0000-4000-8000-000000000002'
  and organization_id = :'org_a' and read_at is null;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.mark_user_notification_read((
  select id from public.user_notifications
  where user_id = '10000000-0000-4000-8000-000000000001'
    and notification_type = 'obligation_reminder'
  order by created_at limit 1
));
do $test$
begin
  begin
    update public.user_notifications
    set read_at = now() + interval '365 days'
    where user_id = '10000000-0000-4000-8000-000000000001'
      and notification_type = 'obligation_reminder';
    raise exception 'An authenticated user directly changed a notification read timestamp';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
do $test$
begin
  begin
    perform public.mark_user_notification_read((
      select id from public.user_notifications
      where user_id = '20000000-0000-4000-8000-000000000002'
        and notification_type = 'obligation_escalation'
      limit 1
    ));
    raise exception 'A user acknowledged another member notification';
  exception when no_data_found then null;
  end;
end;
$test$;

reset role;
do $test$
begin
  begin
    update public.user_notifications set title = 'Tampered notification'
    where id = (
      select id from public.user_notifications
      where user_id = '10000000-0000-4000-8000-000000000001'
      limit 1
    );
    raise exception 'Notification content was unexpectedly mutable';
  exception when check_violation then null;
  end;
  begin
    delete from public.user_notifications
    where user_id = '10000000-0000-4000-8000-000000000001';
    raise exception 'Notification history was unexpectedly deletable';
  exception when check_violation then null;
  end;
end;
$test$;

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
reset role;
update public.organization_memberships
set role = 'manager'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';

-- Do not create an approval request that no independent owner/admin can ever decide.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  begin
    perform public.request_contract_approval(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Independent support agreement'),
      'This must not become an orphaned request.'
    );
    raise exception 'A request was created without an independent active owner or administrator';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.request_contract_approval(:'org_a', :'contract_second_id', 'Resubmitted after revision.') as cancelled_approval_id \gset
select public.cancel_contract_approval_request(:'org_a', :'cancelled_approval_id');
select 1 / case when
  (select status = 'cancelled' from public.contract_approvals where id = :'cancelled_approval_id')
then 1 else 0 end;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'active');
select public.change_contract_obligation_status(
  :'org_a',
  (select id from public.contract_obligations where contract_id = :'contract_test_id' and title = 'Initial delivery'),
  'in_progress'
);
select public.change_contract_obligation_status(
  :'org_a',
  (select id from public.contract_obligations where contract_id = :'contract_test_id' and title = 'Initial delivery'),
  'fulfilled'
);
select public.add_contract_evidence(
  :'org_a',
  :'contract_test_id',
  (select id from public.contract_obligations where contract_id = :'contract_test_id' and title = 'Initial delivery'),
  'note',
  'Delivery receipt',
  'Signed delivery note reviewed by the organization manager'
) as contract_evidence_test_id \gset

select 1 / case when count(*) = 1
  and min(evidence_type) = 'note'
  then 1 else 0 end
from public.contract_evidence
where id = :'contract_evidence_test_id'
  and contract_id = :'contract_test_id';

select public.add_contract_evidence(
  :'org_a', :'contract_test_id', null,
  'document_reference', 'Supporting private document', :'document_id'
) as contract_document_evidence_id \gset
select 1 / case when count(*) = 1
  and bool_and(document_id = :'document_id'::uuid)
  and min(reference) = :'document_id'
  then 1 else 0 end
from public.contract_evidence
where id = :'contract_document_evidence_id'
  and organization_id = :'org_a';

-- psql variables are not expanded inside dollar-quoted PL/pgSQL blocks.
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.contract_id', :'contract_test_id', false);
select set_config('pactora.test.document_id', :'document_id', false);

-- A document that has been archived cannot be linked by a new evidence record.
update public.documents
set status = 'archived', archived_at = now()
where id = :'document_id' and organization_id = :'org_a';
do $test$
begin
  begin
    perform public.add_contract_evidence(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.contract_id')::uuid,
      null,
      'document_reference',
      'Archived private document',
      current_setting('pactora.test.document_id')
    );
    raise exception 'An archived private document was unexpectedly linked';
  exception when foreign_key_violation then null;
  end;
end;
$test$;

do $test$
begin
  begin
    perform public.add_contract_evidence(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      null, 'document_reference', 'Unknown private document',
      '30000000-0000-4000-8000-000000000099'
    );
    raise exception 'An unknown private document was unexpectedly linked';
  exception when foreign_key_violation then null;
  end;
end;
$test$;

select 1 / case when count(*) = 1
  and min(status) = 'fulfilled'
  and count(*) filter (where completed_by = '10000000-0000-4000-8000-000000000001') = 1
  and min(completed_at) is not null
  then 1 else 0 end
from public.contract_obligations
where contract_id = :'contract_test_id' and title = 'Initial delivery';

select 1 / case when count(*) = 9
  and count(*) filter (where event_type = 'evidence.added') = 2
  then 1 else 0 end
from public.contract_events where contract_id = :'contract_test_id';

do $test$
begin
  begin
    perform public.add_contract_evidence(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      (select id from public.contract_obligations where contract_id = (select id from public.contracts where title = 'Independent support agreement') limit 1),
      'note',
      'Cross-contract evidence',
      'This must be rejected'
    );
    raise exception 'Evidence from another contract was unexpectedly accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.change_contract_obligation_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contract_obligations where contract_id = (select id from public.contracts where title = 'Managed services agreement') and title = 'Initial delivery'),
      'open'
    );
    raise exception 'A fulfilled obligation was unexpectedly reopened';
  exception when check_violation then null;
  end;
end;
$test$;

-- A manager in one organization must not read another tenant's contracts.
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contracts where organization_id = :'org_b';

do $test$
begin
  begin
    perform public.change_contract_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      'completed'
    );
    raise exception 'A contract with an open obligation was unexpectedly completed';
  exception when check_violation then null;
  end;
end;
$test$;

-- Close every remaining open fixture through the audited lifecycle RPC before completing the contract.
select public.change_contract_obligation_status(:'org_a', o.id, 'waived')
from public.contract_obligations o
where o.contract_id = :'contract_test_id'
  and o.status in ('open','in_progress');
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contract_obligations
where contract_id = :'contract_test_id' and status in ('open','in_progress');
select public.change_contract_status(:'org_a', :'contract_test_id', 'completed');
reset role;
do $test$
begin
  begin
    perform public.change_contract_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'), 'active'
    );
    raise exception 'A completed contract was unexpectedly reopened';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.contract_events set details = '{}'::jsonb
    where contract_id = (select id from public.contracts where title = 'Managed services agreement');
    raise exception 'Contract event history unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.contract_events where contract_id = (select id from public.contracts where title = 'Managed services agreement');
    raise exception 'Contract event history unexpectedly deleted';
  exception when check_violation then null;
  end;
  begin
    update public.contract_approvals set decision_note = 'tampered'
    where contract_id = (select id from public.contracts where title = 'Independent support agreement')
      and status = 'cancelled';
    raise exception 'Contract approval history unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.contract_approvals
    where contract_id = (select id from public.contracts where title = 'Independent support agreement');
    raise exception 'Contract approval history unexpectedly deleted';
  exception when check_violation then null;
  end;
end;
$test$;

-- Suspended members immediately lose access to their notification history and acknowledgement RPC.
reset role;
select id as suspended_notification_id
from public.user_notifications
where user_id = '20000000-0000-4000-8000-000000000002'
  and notification_type = 'obligation_escalation'
limit 1 \gset
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'suspended');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.user_notifications where organization_id = :'org_a';
select set_config('test.notification_id', :'suspended_notification_id', false);
do $test$
begin
  begin
    perform public.mark_user_notification_read(current_setting('test.notification_id')::uuid);
    raise exception 'A suspended member acknowledged a notification';
  exception when no_data_found then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'active');

set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contracts where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contract_obligations where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contract_approvals where organization_id = :'org_a';
do $test$
begin
  begin
    perform public.create_contract_with_obligations(
      (select id from public.organizations where slug = 'pactora-test-org'), 'Forbidden contract', 'Unauthorized party', 'service',
      'XOF', null, current_date, null, null, null, '[]'::jsonb
    );
    raise exception 'A regular member unexpectedly created a contract';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Contract summary RPC returns exact organization-wide totals, uses the tenant timezone,
-- and cannot be used to enumerate another tenant's reporting data.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when (
  select s.total_contracts = (select count(*) from public.contracts c where c.organization_id = :'org_a')
     and s.active_contracts = (select count(*) from public.contracts c where c.organization_id = :'org_a' and c.status = 'active')
     and s.open_obligations = (select count(*) from public.contract_obligations o join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id where o.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress'))
     and s.due_soon_obligations = (select count(*) from public.contract_obligations o join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id where o.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress') and o.due_date between s.as_of_date and s.as_of_date + 7)
     and s.overdue_obligations = (select count(*) from public.contract_obligations o join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id where o.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress') and o.due_date < s.as_of_date)
  from public.get_contract_register_summary(:'org_a') s
) then 1 else 0 end;

select set_config('pactora.test.org_b', :'org_b', false);
-- A manager in org A cannot read the summary for unrelated org B.
do $test$
begin
  begin
    perform public.get_contract_register_summary(current_setting('pactora.test.org_b')::uuid);
    raise exception 'A manager unexpectedly read another tenant summary';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Priority obligations are organization-wide and must not depend on the visible register page.
select set_config('pactora.test.org_a', :'org_a', false);
select 1 / case when (
  select count(*) <= 8
     and coalesce(bool_and(p.due_date <= p.as_of_date + 7), true)
     and coalesce(bool_and(c.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress')), true)
  from public.get_contract_priority_obligations(:'org_a') p
  join public.contracts c on c.id = p.contract_id
  join public.contract_obligations o on o.id = p.obligation_id and o.contract_id = p.contract_id
) then 1 else 0 end;

do $test$
declare
  expected_ids uuid[];
  actual_ids uuid[];
begin
  select coalesce(array_agg(q.id order by q.id), array[]::uuid[]) into expected_ids
  from (
    select o.id
    from public.contract_obligations o
    join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id
    join public.organizations g on g.id = o.organization_id
    where o.organization_id = current_setting('pactora.test.org_a')::uuid
      and c.status = 'active' and o.status in ('open','in_progress')
      and o.due_date is not null
      and o.due_date <= (now() at time zone g.timezone)::date + 7
    order by o.due_date asc, o.created_at asc, o.id asc
    limit 8
  ) q;
  select coalesce(array_agg(p.obligation_id order by p.obligation_id), array[]::uuid[]) into actual_ids
  from public.get_contract_priority_obligations(current_setting('pactora.test.org_a')::uuid) p;
  if expected_ids is distinct from actual_ids then
    raise exception 'Contract priority RPC did not return the exact top-eight obligations';
  end if;
  begin
    perform public.get_contract_priority_obligations(current_setting('pactora.test.org_b')::uuid);
    raise exception 'A manager unexpectedly read another tenant priority queue';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Link-preview quota is atomic, user-scoped and unavailable for direct table access.
do $test$
declare
  attempt integer;
begin
  for attempt in 1..30 loop
    if not public.consume_link_preview_quota(30) then
      raise exception 'Link-preview quota was exhausted before request 30';
    end if;
  end loop;
  if public.consume_link_preview_quota(30) then
    raise exception 'Link-preview quota allowed request 31';
  end if;

  -- Image quota is independent: exhausting metadata requests does not block image requests.
  for attempt in 1..100 loop
    if not public.consume_link_preview_image_quota(100) then
      raise exception 'Image proxy quota was exhausted before request %', attempt;
    end if;
  end loop;
  if public.consume_link_preview_image_quota(100) then
    raise exception 'Image proxy quota allowed request 101';
  end if;

  begin
    perform 1 from public.link_preview_image_usage;
    raise exception 'Authenticated role unexpectedly read image proxy quota records';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.link_preview_cache;
    raise exception 'Authenticated role unexpectedly read the service-only link preview cache';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.link_preview_usage;
    raise exception 'Authenticated role unexpectedly read link preview quota records';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Link-preview retention deletes expired cache and old quota rows in bounded batches.
reset role;
insert into public.link_preview_cache (
  organization_id, url_hash, requested_url, final_url, title, description, site_name, fetched_at, expires_at
) values
  (:'org_a', repeat('a', 64), 'https://expired.example.test', 'https://expired.example.test', 'Expired', '', '', now() - interval '2 days', now() - interval '1 day'),
  (:'org_a', repeat('b', 64), 'https://fresh.example.test', 'https://fresh.example.test', 'Fresh', '', '', now(), now() + interval '1 day');

insert into public.link_preview_usage (user_id, period_start, request_count, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 120, 2, now()),
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 5, 3, now());

insert into public.link_preview_image_usage (user_id, period_start, request_count, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 120, 4, now()),
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 5, 5, now());

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
do $test$
begin
  begin
    perform public.cleanup_link_preview_data(100, 90, 100);
    raise exception 'Authenticated user unexpectedly ran link preview retention';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select 1 / case when cache_rows_deleted = 1 and usage_rows_deleted = 2 then 1 else 0 end
from public.cleanup_link_preview_data(100, 90, 100);

reset role;
select 1 / case when
  not exists (select 1 from public.link_preview_cache where url_hash = repeat('a', 64))
  and exists (select 1 from public.link_preview_cache where url_hash = repeat('b', 64))
  and not exists (
    select 1 from public.link_preview_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 120
  )
  and exists (
    select 1 from public.link_preview_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 5
  )
  and not exists (
    select 1 from public.link_preview_image_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 120
  )
  and exists (
    select 1 from public.link_preview_image_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 5
  )
then 1 else 0 end;


-- Single-flight link preview fetch locks are atomic, tenant-scoped and owner-released.
reset role;
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.org_b', :'org_b', false);
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
do $test$
declare
  first_owner uuid := '20000000-0000-4000-8000-000000000001';
  second_owner uuid := '20000000-0000-4000-8000-000000000002';
  test_hash text := repeat('c', 64);
begin
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, first_owner, 15) then
    raise exception 'First link preview fetch lock was not acquired';
  end if;
  if public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, second_owner, 15) then
    raise exception 'Concurrent duplicate link preview fetch lock was acquired';
  end if;
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_b')::uuid, test_hash, second_owner, 15) then
    raise exception 'A separate tenant could not acquire its own fetch lock';
  end if;
  if public.release_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, second_owner) then
    raise exception 'A non-owner released another request fetch lock';
  end if;
  if not public.release_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, first_owner) then
    raise exception 'Lock owner could not release its fetch lock';
  end if;
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, second_owner, 15) then
    raise exception 'Released link preview fetch lock could not be reacquired';
  end if;
  update public.link_preview_fetch_locks
  set lease_expires_at = now() - interval '1 second'
  where organization_id = current_setting('pactora.test.org_a')::uuid and url_hash = test_hash;
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, first_owner, 15) then
    raise exception 'Expired link preview fetch lease could not be recovered';
  end if;
  if exists (
    select 1 from public.link_preview_fetch_locks
    where organization_id = current_setting('pactora.test.org_a')::uuid and url_hash = test_hash and owner_token <> first_owner
  ) then
    raise exception 'Expired fetch lease was not reassigned to the new owner';
  end if;
end;
$test$;
reset role;


-- A failed overpayment cannot create a receipt.
select 1 / case when count(*) = 2 then 1 else 0 end
from public.payment_receipts
where sales_document_id = :'invoice_id';

-- Receipt records are immutable even for the database owner.
reset role;
do $test$
begin
  begin
    update public.payment_receipts
    set payer_name = 'Tampered payer'
    where organization_id = current_setting('pactora.test.org_a')::uuid;
    raise exception 'Payment receipt snapshot unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.payment_receipts
    where organization_id = current_setting('pactora.test.org_a')::uuid;
    raise exception 'Payment receipt unexpectedly deleted';
  exception when check_violation then null;
  end;
end;
$test$;

-- An authenticated user outside the tenant cannot read or forge receipts.
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.payment_receipts
where organization_id = :'org_a';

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
      'FAC-FORGED', 'Forged Org', 'Forged Payer',
      auth.uid(), now()
    );
    raise exception 'Authenticated user unexpectedly forged a payment receipt';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
