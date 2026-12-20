create or replace function public.cancel_marketplace_creator_payout_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path=public
as $$
declare r public.marketplace_creator_payout_requests;
begin
 if auth.uid() is null then
  raise exception 'Authentication required' using errcode='42501';
 end if;

 select * into r
 from public.marketplace_creator_payout_requests
 where id=p_request_id
 for update;

 if not found or r.creator_user_id<>auth.uid() then
  raise exception 'Payout request not found' using errcode='42501';
 end if;

 if r.status<>'requested' then
  raise exception 'Only pending payout requests can be canceled';
 end if;

 update public.marketplace_creator_payout_requests
 set status='canceled',updated_at=now()
 where id=r.id;
end;
$$;

revoke all on function public.cancel_marketplace_creator_payout_request(uuid) from public,anon;
grant execute on function public.cancel_marketplace_creator_payout_request(uuid) to authenticated;
