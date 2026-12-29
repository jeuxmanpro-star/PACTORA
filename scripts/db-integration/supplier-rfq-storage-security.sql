\set ON_ERROR_STOP on

-- Storage upload tickets are one-use, short-lived bearer capabilities.
-- Seed fixture rows as the database owner: service_role is intentionally not
-- granted broad table access in this schema and is not needed for test setup.
begin;
set role postgres;

select id as rfq_upload_test_org
from public.organizations
where slug = 'pactora-test-org'
\gset

insert into public.supplier_rfqs (
  organization_id, rfq_number, title, currency, status, created_by
) values (
  :'rfq_upload_test_org', 'RFQ-UPLOAD-SECURITY-TEST', 'Upload ticket security test',
  'XOF', 'open', '10000000-0000-4000-8000-000000000001'
) returning id as rfq_upload_test_rfq
\gset

insert into public.supplier_rfq_lines (
  id, organization_id, rfq_id, position, description, quantity
) values (
  '10000000-0000-4000-8000-000000000010',
  :'rfq_upload_test_org', :'rfq_upload_test_rfq', 1, 'Security test item', 1
);

insert into public.business_contacts (
  organization_id, kind, display_name, email, created_by
) values (
  :'rfq_upload_test_org', 'supplier', 'Upload Security Supplier',
  'rfq-upload-security@example.test', '10000000-0000-4000-8000-000000000001'
) returning id as rfq_upload_test_supplier
\gset

insert into public.supplier_rfq_suppliers (
  organization_id, rfq_id, supplier_contact_id, response_status
) values (
  :'rfq_upload_test_org', :'rfq_upload_test_rfq',
  :'rfq_upload_test_supplier', 'invited'
);

insert into public.supplier_rfq_quotes (
  id, organization_id, rfq_id, supplier_contact_id, currency,
  subtotal_minor, tax_minor, total_minor, submitted_by
) values (
  '10000000-0000-4000-8000-000000000011',
  :'rfq_upload_test_org', :'rfq_upload_test_rfq', :'rfq_upload_test_supplier',
  'XOF', 100, 0, 100, '10000000-0000-4000-8000-000000000001'
);

insert into public.supplier_rfq_invitation_links (
  organization_id, rfq_id, supplier_contact_id, token_hash, created_by, expires_at
) values (
  :'rfq_upload_test_org', :'rfq_upload_test_rfq',
  :'rfq_upload_test_supplier', repeat('d', 64),
  '10000000-0000-4000-8000-000000000001', now() + interval '1 day'
) returning id as rfq_upload_test_invitation
\gset

insert into public.supplier_rfq_attachment_upload_tickets (
  organization_id, rfq_id, supplier_contact_id, invitation_link_id,
  object_path, original_name, mime_type, byte_size, expires_at
) values (
  :'rfq_upload_test_org', :'rfq_upload_test_rfq',
  :'rfq_upload_test_supplier', :'rfq_upload_test_invitation',
  'supplier-rfq/security-test/active.pdf', 'active.pdf',
  'application/pdf', 1024, now() + interval '15 minutes'
);

insert into public.supplier_rfq_attachment_upload_tickets (
  organization_id, rfq_id, supplier_contact_id, invitation_link_id,
  object_path, original_name, mime_type, byte_size, expires_at
) values (
  :'rfq_upload_test_org', :'rfq_upload_test_rfq',
  :'rfq_upload_test_supplier', :'rfq_upload_test_invitation',
  'supplier-rfq/security-test/expired.pdf', 'expired.pdf',
  'application/pdf', 1024, now() - interval '1 second'
);

insert into public.supplier_rfq_attachment_upload_tickets (
  organization_id, rfq_id, supplier_contact_id, invitation_link_id,
  object_path, original_name, mime_type, byte_size, expires_at, consumed_at
) values (
  :'rfq_upload_test_org', :'rfq_upload_test_rfq',
  :'rfq_upload_test_supplier', :'rfq_upload_test_invitation',
  'supplier-rfq/security-test/consumed.pdf', 'consumed.pdf',
  'application/pdf', 1024, now() + interval '15 minutes', now()
);

reset role;
set role anon;

do $rfq_upload_ticket_security$
begin
  if not public.can_upload_supplier_rfq_object('supplier-rfq/security-test/active.pdf') then
    raise exception 'A valid, unused upload ticket was rejected';
  end if;
  if public.can_upload_supplier_rfq_object('supplier-rfq/security-test/expired.pdf') then
    raise exception 'An expired upload ticket still authorizes anonymous Storage writes';
  end if;
  if public.can_upload_supplier_rfq_object('supplier-rfq/security-test/consumed.pdf') then
    raise exception 'A consumed upload ticket still authorizes anonymous Storage writes';
  end if;
  if public.can_upload_supplier_rfq_object('supplier-rfq/security-test/unknown.pdf') then
    raise exception 'An unknown upload path unexpectedly received authorization';
  end if;
end;
$rfq_upload_ticket_security$;


do $rfq_portal_rate_limit$
declare
 attempt integer;
 message_limited boolean := false;
 upload_limited boolean := false;
 quote_limited boolean := false;
begin
 for attempt in 1..10 loop
  perform public.send_supplier_rfq_message_by_invitation(repeat('d',64),'Rate-limit integration test message');
 end loop;
 begin
  perform public.send_supplier_rfq_message_by_invitation(repeat('d',64),'Eleventh message must be blocked');
 exception when sqlstate 'P0001' then message_limited:=true;
 end;
 if not message_limited then raise exception 'Supplier portal accepted more than 10 messages per invitation per hour'; end if;

 for attempt in 1..10 loop
  perform public.create_supplier_rfq_attachment_ticket(repeat('d',64),'rate-limit-'||attempt||'.pdf','application/pdf',1024);
 end loop;
 begin
  perform public.create_supplier_rfq_attachment_ticket(repeat('d',64),'rate-limit-overflow.pdf','application/pdf',1024);
 exception when sqlstate 'P0001' then upload_limited:=true;
 end;
 if not upload_limited then raise exception 'Supplier portal accepted more than 10 attachment tickets per invitation per hour'; end if;

 for attempt in 1..5 loop
  perform public.submit_supplier_rfq_quote_revision_by_invitation(
   repeat('d',64),null,null,current_date+1,null,
   jsonb_build_array(jsonb_build_object(
    'rfq_line_id','10000000-0000-4000-8000-000000000010',
    'unit_price_minor',100,'tax_rate',0
   ))
  );
 end loop;
 begin
  perform public.submit_supplier_rfq_quote_revision_by_invitation(
   repeat('d',64),null,null,current_date+1,null,
   jsonb_build_array(jsonb_build_object(
    'rfq_line_id','10000000-0000-4000-8000-000000000010',
    'unit_price_minor',100,'tax_rate',0
   ))
  );
 exception when sqlstate 'P0001' then quote_limited:=true;
 end;
 if not quote_limited then raise exception 'Supplier portal accepted more than 5 quote revisions per invitation per 24 hours'; end if;
end;
$rfq_portal_rate_limit$;

do $rfq_portal_read_rate_limit$
declare
 attempt integer;
 resolved jsonb;
 messages jsonb;
 attachments jsonb;
begin
 for attempt in 1..120 loop
  resolved := public.resolve_supplier_rfq_invitation(repeat('d',64));
  if resolved is null then
   raise exception 'Supplier portal read limit blocked a request before 120 reads';
  end if;
 end loop;

 resolved := public.resolve_supplier_rfq_invitation(repeat('d',64));
 if resolved is not null then
  raise exception 'Supplier portal accepted more than 120 reads per invitation per hour';
 end if;

 messages := public.list_supplier_rfq_messages_by_invitation(repeat('d',64));
 attachments := public.list_supplier_rfq_attachments_by_invitation(repeat('d',64));
 if messages <> '[]'::jsonb or attachments <> '[]'::jsonb then
  raise exception 'Supplier portal message or attachment reads bypassed the shared read quota';
 end if;
end;
$rfq_portal_read_rate_limit$;

reset role;
rollback;

\echo "Supplier RFQ upload-ticket expiry, replay and portal rate-limit assertions passed."
