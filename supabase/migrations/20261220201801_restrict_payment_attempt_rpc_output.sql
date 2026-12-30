drop function public.register_marketplace_pact_payment_attempt(uuid,text,text);
create function public.register_marketplace_pact_payment_attempt(p_order_id uuid,p_provider_code text,p_idempotency_key text)
returns table(attempt_id uuid,order_id uuid,merchant_transaction_id text,amount_minor bigint,currency text,status text,checkout_url text)
language plpgsql security definer set search_path=public as $$
declare o public.marketplace_pact_orders; a public.marketplace_pact_payment_attempts;
begin
 select * into o from public.marketplace_pact_orders where id=p_order_id for update;
 if not found or o.purchaser_user_id<>auth.uid() or not public.is_org_member(o.buyer_organization_id) then
  raise exception 'Order access denied' using errcode='42501';
 end if;
 if o.status<>'pending' or o.expires_at<=now() then raise exception 'Order is not payable'; end if;
 if p_provider_code not in ('cinetpay','paydunya') or char_length(coalesce(p_idempotency_key,'')) not between 8 and 128 or p_idempotency_key !~ '^[A-Za-z0-9._:-]+$' then
  raise exception 'Invalid provider attempt';
 end if;
 select * into a from public.marketplace_pact_payment_attempts where idempotency_key=p_idempotency_key;
 if found then
  if a.order_id<>p_order_id then raise exception 'Idempotency key already used'; end if;
  return query select a.id,a.order_id,a.merchant_transaction_id,a.amount_minor,a.currency,a.status,a.checkout_url;
  return;
 end if;
 insert into public.marketplace_pact_payment_attempts(order_id,provider_code,idempotency_key,merchant_transaction_id,amount_minor,currency)
 values(p_order_id,p_provider_code,p_idempotency_key,p_idempotency_key,o.gross_amount_minor,o.currency)
 returning * into a;
 return query select a.id,a.order_id,a.merchant_transaction_id,a.amount_minor,a.currency,a.status,a.checkout_url;
end; $$;
revoke all on function public.register_marketplace_pact_payment_attempt(uuid,text,text) from public,anon;
grant execute on function public.register_marketplace_pact_payment_attempt(uuid,text,text) to authenticated;
comment on function public.register_marketplace_pact_payment_attempt(uuid,text,text) is 'Returns only buyer-safe attempt fields. Provider payment and notify tokens are never exposed to authenticated clients.';
