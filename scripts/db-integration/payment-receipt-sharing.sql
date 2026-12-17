\set ON_ERROR_STOP on

-- Share-link lifecycle: manager creation, anonymous metadata/PDF resolution, revocation and audit.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select id as share_test_org from public.organizations where slug = 'pactora-test-org' \gset
select id as share_test_receipt from public.payment_receipts
where organization_id = :'share_test_org'
order by issued_at desc limit 1 \gset

select public.create_payment_receipt_share_link(
  :'share_test_org',
  :'share_test_receipt',
  repeat('a', 64),
  now() + interval '7 days'
) as share_test_link \gset

-- Anonymous callers receive only the intentionally limited receipt presentation fields.
set role anon;
select 1 / case when count(*) = 1
  and min(receipt_number) is not null
  and min(organization_name) is not null
  and min(payer_name) is not null
  then 1 else 0 end
from public.resolve_payment_receipt_share(repeat('a', 64));

-- PDF access is a separate resolver and creates a distinct download event.
select 1 / case when count(*) = 1 and min(receipt_number) is not null
  then 1 else 0 end
from public.resolve_payment_receipt_share_pdf(repeat('a', 64));

-- Malformed/unknown tokens do not resolve.
select 1 / case when count(*) = 0
  then 1 else 0 end
from public.resolve_payment_receipt_share(repeat('b', 64));

reset role;
set role authenticated;
select public.revoke_payment_receipt_share_link(:'share_test_org', :'share_test_link');

set role anon;
select 1 / case when count(*) = 0
  then 1 else 0 end
from public.resolve_payment_receipt_share(repeat('a', 64));

reset role;
select 1 / case when
  (select count(*) = 4 from public.payment_receipt_share_events where share_link_id = :'share_test_link')
  and
  (select count(*) = 1 from public.payment_receipt_share_events where share_link_id = :'share_test_link' and event_type = 'created')
  and
  (select count(*) = 1 from public.payment_receipt_share_events where share_link_id = :'share_test_link' and event_type = 'viewed')
  and
  (select count(*) = 1 from public.payment_receipt_share_events where share_link_id = :'share_test_link' and event_type = 'downloaded')
  and
  (select count(*) = 1 from public.payment_receipt_share_events where share_link_id = :'share_test_link' and event_type = 'revoked')
then 1 else 0 end;

-- The raw token never appears in the persisted share-link record.
select 1 / case when
  (select token_hash = repeat('a', 64) and revoked_at is not null
   from public.payment_receipt_share_links where id = :'share_test_link')
then 1 else 0 end;

\echo "Receipt share-link lifecycle assertions passed."
