create or replace function public.review_marketplace_creator_payout_request(p_request_id uuid,p_action text,p_note text default null,p_provider_code text default null,p_provider_transfer_ref text default null)
returns void language plpgsql security definer set search_path=public as $$
declare r public.marketplace_creator_payout_requests; v_balance bigint; v_reserved bigint;
begin
 if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role','')<>'platform_admin' then raise exception 'Platform administrator permission required' using errcode='42501'; end if;
 select * into r from public.marketplace_creator_payout_requests where id=p_request_id for update;
 if not found then raise exception 'Payout request not found'; end if;
 if p_action='approve' and r.status='requested' then
  update public.marketplace_creator_payout_requests set status='approved',reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now(),admin_note=nullif(left(btrim(coalesce(p_note,'')),1000),'') where id=r.id;
 elsif p_action='processing' and r.status='approved' then
  if p_provider_code is not null and p_provider_code not in ('cinetpay','paydunya','manual') then raise exception 'Unsupported payout provider'; end if;
  update public.marketplace_creator_payout_requests set status='processing',provider_code=coalesce(p_provider_code,provider_code),reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now(),admin_note=nullif(left(btrim(coalesce(p_note,'')),1000),'') where id=r.id;
 elsif p_action='reject' and r.status in ('requested','approved','processing') then
  update public.marketplace_creator_payout_requests set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now(),admin_note=nullif(left(btrim(coalesce(p_note,'')),1000),'') where id=r.id;
 elsif p_action='paid' and r.status in ('approved','processing') then
  if p_provider_code is null or p_provider_code not in ('cinetpay','paydunya','manual') or char_length(coalesce(p_provider_transfer_ref,'')) not between 1 and 255 then
   raise exception 'Confirmed transfer provider and reference are required';
  end if;
  perform 1 from public.marketplace_creator_profiles where user_id=r.creator_user_id for update;
  select coalesce(sum(amount_minor),0)::bigint into v_balance from public.marketplace_creator_ledger_entries where creator_user_id=r.creator_user_id and currency=r.currency;
  select coalesce(sum(amount_minor),0)::bigint into v_reserved from public.marketplace_creator_payout_requests where creator_user_id=r.creator_user_id and currency=r.currency and status in ('requested','approved','processing') and id<>r.id;
  if v_balance-v_reserved<r.amount_minor then raise exception 'Creator balance no longer covers this payout request'; end if;
  update public.marketplace_creator_payout_requests set status='paid',provider_code=p_provider_code,provider_transfer_ref=p_provider_transfer_ref,reviewed_by=auth.uid(),reviewed_at=now(),paid_at=now(),updated_at=now(),admin_note=nullif(left(btrim(coalesce(p_note,'')),1000),'') where id=r.id;
  insert into public.marketplace_creator_ledger_entries(creator_user_id,creator_organization_id,payout_request_id,entry_type,amount_minor,currency,description)
  values(r.creator_user_id,null,r.id,'payout_debit',-r.amount_minor,r.currency,'Reversement créateur confirmé')
  on conflict(payout_request_id,entry_type) where payout_request_id is not null do nothing;
 else raise exception 'Invalid payout state transition';
 end if;
end; $$;
revoke all on function public.review_marketplace_creator_payout_request(uuid,text,text,text,text) from public,anon;
grant execute on function public.review_marketplace_creator_payout_request(uuid,text,text,text,text) to authenticated;
