alter table public.marketplace_pact_payment_attempts add column if not exists provider_merchant_ref text, add column if not exists provider_notify_token text, add column if not exists provider_payment_token text;
create unique index if not exists marketplace_pact_payment_attempts_merchant_ref_idx on public.marketplace_pact_payment_attempts(provider_code,provider_merchant_ref) where provider_merchant_ref is not null;
create or replace function public.attach_marketplace_cinetpay_checkout(p_attempt_id uuid,p_merchant_ref text,p_transaction_ref text,p_payment_token text,p_notify_token text,p_checkout_url text)
returns public.marketplace_pact_payment_attempts language plpgsql security definer set search_path=public as $$
declare a public.marketplace_pact_payment_attempts;
begin
 if p_merchant_ref !~ '^PT[A-F0-9]{28}$' or char_length(coalesce(p_transaction_ref,'')) not between 1 and 255 or char_length(coalesce(p_payment_token,'')) not between 1 and 255 or char_length(coalesce(p_notify_token,'')) not between 1 and 255 or p_checkout_url !~ '^https://[^[:space:]]+$' then raise exception 'Invalid CinetPay checkout response'; end if;
 select * into a from public.marketplace_pact_payment_attempts where id=p_attempt_id for update;
 if not found or a.provider_code<>'cinetpay' then raise exception 'CinetPay attempt not found'; end if;
 if a.status='requires_action' and a.provider_merchant_ref=p_merchant_ref and a.provider_transaction_ref=p_transaction_ref then return a; end if;
 if a.status<>'created' then raise exception 'Payment attempt is not attachable'; end if;
 update public.marketplace_pact_payment_attempts set provider_merchant_ref=p_merchant_ref,provider_transaction_ref=p_transaction_ref,provider_payment_token=p_payment_token,provider_notify_token=p_notify_token,checkout_url=p_checkout_url,status='requires_action',updated_at=now() where id=p_attempt_id returning * into a;
 return a;
end; $$;
revoke all on function public.attach_marketplace_cinetpay_checkout(uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.attach_marketplace_cinetpay_checkout(uuid,text,text,text,text,text) to service_role;
create or replace function public.fail_marketplace_pact_payment(p_attempt_id uuid,p_provider_event_id text,p_event_type text,p_payload_sha256 text)
returns boolean language plpgsql security definer set search_path=public as $$
declare a public.marketplace_pact_payment_attempts; o public.marketplace_pact_orders; event_id uuid;
begin
 select * into a from public.marketplace_pact_payment_attempts where id=p_attempt_id for update;
 if not found then raise exception 'Payment attempt not found'; end if;
 if char_length(coalesce(p_provider_event_id,'')) not between 1 and 255 or p_payload_sha256 !~ '^[a-f0-9]{64}$' then raise exception 'Invalid provider event'; end if;
 insert into public.marketplace_provider_events(provider_code,provider_event_id,payment_attempt_id,event_type,payload_sha256) values(a.provider_code,p_provider_event_id,p_attempt_id,p_event_type,p_payload_sha256) on conflict(provider_code,provider_event_id) do nothing returning id into event_id;
 if event_id is null then return true; end if;
 select * into o from public.marketplace_pact_orders where id=a.order_id for update;
 if o.status='paid' then raise exception 'A paid order cannot be failed'; end if;
 if a.status not in ('succeeded','refunded') then update public.marketplace_pact_payment_attempts set status='failed',updated_at=now() where id=p_attempt_id; end if;
 if o.status='pending' then update public.marketplace_pact_orders set status='failed',updated_at=now() where id=o.id; end if;
 update public.marketplace_provider_events set processed_at=now() where id=event_id;
 return true;
end; $$;
revoke all on function public.fail_marketplace_pact_payment(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.fail_marketplace_pact_payment(uuid,text,text,text) to service_role;