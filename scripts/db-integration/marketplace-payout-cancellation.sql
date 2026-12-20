\set ON_ERROR_STOP on

-- The owner identity and organization are seeded by assertions.sql.
reset role;
insert into public.marketplace_creator_profiles(user_id,slug,display_name)
values('10000000-0000-4000-8000-000000000001','payout-cancel-test-owner','Payout Cancellation Test')
on conflict(user_id) do nothing;

insert into public.marketplace_creator_ledger_entries(
 creator_user_id,creator_organization_id,entry_type,amount_minor,currency,description
) values(
 '10000000-0000-4000-8000-000000000001',
 (select id from public.organizations where slug='pactora-test-org'),
 'adjustment_credit',10000,'XOF','Payout cancellation integration fixture'
);

insert into public.marketplace_creator_payout_requests(creator_user_id,currency,amount_minor)
values('10000000-0000-4000-8000-000000000001','XOF',5000)
returning id as cancel_request_id \gset

insert into public.marketplace_creator_payout_requests(creator_user_id,currency,amount_minor)
values('10000000-0000-4000-8000-000000000001','XOF',2000)
returning id as protected_request_id \gset

insert into public.marketplace_creator_payout_requests(creator_user_id,currency,amount_minor,status)
values('10000000-0000-4000-8000-000000000001','XOF',1000,'approved')
returning id as approved_request_id \gset

-- The pending request reserves part of the balance.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select 1 / case when available_minor=5000 then 1 else 0 end
from public.get_marketplace_creator_balance('XOF');

-- The creator can cancel their own pending request; its row remains in history.
select public.cancel_marketplace_creator_payout_request(:'cancel_request_id');
select 1 / case when count(*)=1 and bool_and(status='canceled')
 then 1 else 0 end
from public.marketplace_creator_payout_requests where id=:'cancel_request_id';
select 1 / case when available_minor=10000 then 1 else 0 end
from public.get_marketplace_creator_balance('XOF');

-- Another authenticated user cannot cancel the creator's request.
select set_config('pactora.test.protected_request', :'protected_request_id', false);
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
do $test$
begin
 begin
  perform public.cancel_marketplace_creator_payout_request(current_setting('pactora.test.protected_request')::uuid);
  raise exception 'An unrelated user canceled a creator payout request';
 exception when insufficient_privilege then null;
 end;
end;
$test$;

-- Even the owner cannot cancel a request already approved by the platform.
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select set_config('pactora.test.approved_request', :'approved_request_id', false);
do $test$
begin
 begin
  perform public.cancel_marketplace_creator_payout_request(current_setting('pactora.test.approved_request')::uuid);
  raise exception 'An approved payout request was unexpectedly canceled';
 exception when raise_exception then
  if sqlerrm<>'Only pending payout requests can be canceled' then raise; end if;
 end;
end;
$test$;
select 1 / case when count(*)=1 and bool_and(status='approved')
 then 1 else 0 end
from public.marketplace_creator_payout_requests where id=:'approved_request_id';

-- The cancellation function is never callable by anonymous visitors.
reset role;
select 1 / case when not has_function_privilege('anon','public.cancel_marketplace_creator_payout_request(uuid)','EXECUTE')
 then 1 else 0 end;
