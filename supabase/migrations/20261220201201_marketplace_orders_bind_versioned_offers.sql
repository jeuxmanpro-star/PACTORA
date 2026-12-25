alter table public.marketplace_pact_orders
 add column if not exists offer_id uuid references public.marketplace_pact_offers(id) on delete restrict,
 add column if not exists offer_version integer;
alter table public.marketplace_pact_orders
 add constraint marketplace_pact_orders_offer_version_pair
 check ((offer_id is null and offer_version is null) or (offer_id is not null and offer_version>0));

create or replace function public.create_marketplace_pact_order(p_package_id uuid,p_buyer_organization_id uuid,p_idempotency_key text)
returns public.marketplace_pact_orders language plpgsql security definer set search_path=public as $$
declare
 v_package public.marketplace_pact_packages;
 v_offer public.marketplace_pact_offers;
 v_policy public.marketplace_commerce_policy;
 v_order public.marketplace_pact_orders;
 v_fee bigint;
begin
 if auth.uid() is null or not public.is_org_member(p_buyer_organization_id) then
  raise exception 'Active buyer organization membership required' using errcode='42501';
 end if;
 if char_length(coalesce(p_idempotency_key,'')) not between 8 and 128 or p_idempotency_key !~ '^[A-Za-z0-9._:-]+$' then
  raise exception 'Invalid idempotency key';
 end if;
 select * into v_order from public.marketplace_pact_orders
  where buyer_organization_id=p_buyer_organization_id and idempotency_key=p_idempotency_key;
 if found then
  if v_order.package_id<>p_package_id then raise exception 'Idempotency key already used for another product'; end if;
  return v_order;
 end if;
 select * into v_package from public.marketplace_pact_packages
  where id=p_package_id and status='published' for share;
 if not found then raise exception 'Published package not found'; end if;
 if v_package.publisher_organization_id=p_buyer_organization_id then
  raise exception 'An organization cannot purchase its own package';
 end if;
 select * into v_offer from public.marketplace_pact_offers
  where package_id=p_package_id and status='active' for share;
 if not found or v_offer.sale_mode<>'paid' or v_offer.amount_minor<=0 then
  raise exception 'A paid active offer is required';
 end if;
 select * into v_policy from public.marketplace_commerce_policy where singleton=true;
 if not found then raise exception 'Marketplace commission policy is not configured'; end if;
 v_fee:=round(v_offer.amount_minor::numeric*v_policy.platform_fee_bps/10000)::bigint;
 insert into public.marketplace_pact_orders(
  package_id,offer_id,offer_version,buyer_organization_id,purchaser_user_id,
  creator_user_id,creator_organization_id,package_version,currency,gross_amount_minor,
  platform_fee_bps,platform_fee_minor,creator_receivable_minor,idempotency_key
 ) values (
  p_package_id,v_offer.id,v_offer.version,p_buyer_organization_id,auth.uid(),
  v_package.publisher_user_id,v_package.publisher_organization_id,v_package.version,
  v_offer.currency,v_offer.amount_minor,v_policy.platform_fee_bps,v_fee,
  v_offer.amount_minor-v_fee,p_idempotency_key
 ) returning * into v_order;
 return v_order;
end; $$;
revoke all on function public.create_marketplace_pact_order(uuid,uuid,text) from public,anon;
grant execute on function public.create_marketplace_pact_order(uuid,uuid,text) to authenticated;
comment on column public.marketplace_pact_orders.offer_id is 'Immutable reference to the exact versioned price offer accepted at checkout.';
