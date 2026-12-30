alter table public.marketplace_pact_payment_attempts
 add column if not exists merchant_transaction_id text;
create unique index if not exists marketplace_pact_attempt_merchant_transaction_unique
 on public.marketplace_pact_payment_attempts(merchant_transaction_id) where merchant_transaction_id is not null;
alter table public.marketplace_pact_payment_attempts
 add constraint marketplace_pact_attempt_checkout_url_https
 check(checkout_url is null or checkout_url ~ '^https://');

create or replace function public.register_marketplace_pact_payment_attempt(p_order_id uuid,p_provider_code text,p_idempotency_key text)
returns public.marketplace_pact_payment_attempts language plpgsql security definer set search_path=public as $$
declare o public.marketplace_pact_orders; a public.marketplace_pact_payment_attempts;
begin
 select * into o from public.marketplace_pact_orders where id=p_order_id for update;
 if not found or o.purchaser_user_id<>auth.uid() or not public.is_org_member(o.buyer_organization_id) then raise exception 'Order access denied' using errcode='42501'; end if;
 if o.status<>'pending' or o.expires_at<=now() then raise exception 'Order is not payable'; end if;
 if p_provider_code not in ('cinetpay','paydunya') or char_length(coalesce(p_idempotency_key,'')) not between 8 and 128 or p_idempotency_key !~ '^[A-Za-z0-9._:-]+$' then raise exception 'Invalid provider attempt'; end if;
 select * into a from public.marketplace_pact_payment_attempts where idempotency_key=p_idempotency_key;
 if found then if a.order_id<>p_order_id then raise exception 'Idempotency key already used'; end if; return a; end if;
 insert into public.marketplace_pact_payment_attempts(order_id,provider_code,idempotency_key,merchant_transaction_id,amount_minor,currency)
 values(p_order_id,p_provider_code,p_idempotency_key,p_idempotency_key,o.gross_amount_minor,o.currency) returning * into a;
 return a;
end; $$;
revoke all on function public.register_marketplace_pact_payment_attempt(uuid,text,text) from public,anon;
grant execute on function public.register_marketplace_pact_payment_attempt(uuid,text,text) to authenticated;

create or replace function public.set_marketplace_pact_checkout_url(p_attempt_id uuid,p_checkout_url text)
returns void language plpgsql security definer set search_path=public as $$
declare v_order public.marketplace_pact_orders;
begin
 select o.* into v_order from public.marketplace_pact_orders o
 join public.marketplace_pact_payment_attempts a on a.order_id=o.id
 where a.id=p_attempt_id for update of a,o;
 if not found or v_order.purchaser_user_id<>auth.uid() or not public.is_org_member(v_order.buyer_organization_id) then
  raise exception 'Payment attempt access denied' using errcode='42501';
 end if;
 if p_checkout_url !~ '^https://' or char_length(p_checkout_url)>2048 then raise exception 'Invalid checkout URL'; end if;
 update public.marketplace_pact_payment_attempts set checkout_url=p_checkout_url,status='requires_action',updated_at=now()
 where id=p_attempt_id and status in ('created','requires_action');
end; $$;
revoke all on function public.set_marketplace_pact_checkout_url(uuid,text) from public,anon;
grant execute on function public.set_marketplace_pact_checkout_url(uuid,text) to authenticated;

create or replace function public.mark_marketplace_pact_payment_failed(p_attempt_id uuid,p_provider_event_id text,p_event_type text,p_payload_sha256 text)
returns void language plpgsql security definer set search_path=public as $$
declare a public.marketplace_pact_payment_attempts; o public.marketplace_pact_orders; event_row uuid;
begin
 select * into a from public.marketplace_pact_payment_attempts where id=p_attempt_id for update;
 if not found then raise exception 'Payment attempt not found'; end if;
 insert into public.marketplace_provider_events(provider_code,provider_event_id,payment_attempt_id,event_type,payload_sha256)
 values(a.provider_code,p_provider_event_id,p_attempt_id,p_event_type,p_payload_sha256)
 on conflict(provider_code,provider_event_id) do nothing returning id into event_row;
 if event_row is null then return; end if;
 select * into o from public.marketplace_pact_orders where id=a.order_id for update;
 if a.status<>'succeeded' and o.status='pending' then
  update public.marketplace_pact_payment_attempts set status='failed',updated_at=now() where id=p_attempt_id and status not in ('succeeded','refunded');
  update public.marketplace_pact_orders set status='failed',updated_at=now() where id=o.id and status='pending';
 end if;
 update public.marketplace_provider_events set processed_at=now() where id=event_row;
end; $$;
revoke all on function public.mark_marketplace_pact_payment_failed(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.mark_marketplace_pact_payment_failed(uuid,text,text,text) to service_role;
