-- Marketplace sales remain separate from tenant sales and Pactora subscriptions.
alter table public.marketplace_pact_packages
 add column if not exists pricing_model text not null default 'free' check(pricing_model in ('free','paid')),
 add column if not exists price_amount_minor bigint,
 add column if not exists price_currency varchar(3);
alter table public.marketplace_pact_packages drop constraint if exists marketplace_pact_packages_price_pair;
alter table public.marketplace_pact_packages add constraint marketplace_pact_packages_price_pair check (
 (pricing_model='free' and price_amount_minor is null and price_currency is null)
 or (pricing_model='paid' and price_amount_minor between 1 and 9007199254740991 and price_currency in ('XOF','XAF','EUR','USD'))
);
create index if not exists marketplace_pact_packages_paid_catalog_idx on public.marketplace_pact_packages(price_currency,price_amount_minor) where status='published' and pricing_model='paid';

create table public.marketplace_commerce_policy (
 singleton boolean primary key default true check(singleton),
 platform_fee_bps integer not null check(platform_fee_bps between 0 and 10000),
 updated_by uuid not null references auth.users(id) on delete restrict,
 updated_at timestamptz not null default now()
);
create table public.marketplace_pact_orders (
 id uuid primary key default gen_random_uuid(),
 package_id uuid not null references public.marketplace_pact_packages(id) on delete restrict,
 buyer_organization_id uuid not null references public.organizations(id) on delete restrict,
 purchaser_user_id uuid not null references auth.users(id) on delete restrict,
 creator_user_id uuid not null references auth.users(id) on delete restrict,
 creator_organization_id uuid not null references public.organizations(id) on delete restrict,
 package_version text not null,
 currency varchar(3) not null check(currency in ('XOF','XAF','EUR','USD')),
 gross_amount_minor bigint not null check(gross_amount_minor between 1 and 9007199254740991),
 platform_fee_bps integer not null check(platform_fee_bps between 0 and 10000),
 platform_fee_minor bigint not null check(platform_fee_minor between 0 and 9007199254740991),
 creator_receivable_minor bigint not null check(creator_receivable_minor between 0 and 9007199254740991),
 status text not null default 'pending' check(status in ('pending','paid','failed','canceled','refunded','expired')),
 idempotency_key text not null check(char_length(idempotency_key) between 8 and 128 and idempotency_key ~ '^[A-Za-z0-9._:-]+$'),
 expires_at timestamptz not null default(now()+interval '30 minutes'),
 paid_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(buyer_organization_id,idempotency_key),
 check(gross_amount_minor=platform_fee_minor+creator_receivable_minor),
 check((status='paid' and paid_at is not null) or (status<>'paid' and paid_at is null))
);
create index marketplace_pact_orders_buyer_history_idx on public.marketplace_pact_orders(buyer_organization_id,created_at desc);
create index marketplace_pact_orders_creator_history_idx on public.marketplace_pact_orders(creator_user_id,created_at desc);

create table public.marketplace_pact_payment_attempts (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.marketplace_pact_orders(id) on delete restrict,
 provider_code text not null check(provider_code in ('cinetpay','paydunya')),
 provider_transaction_ref text,
 idempotency_key text not null unique check(char_length(idempotency_key) between 8 and 128),
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 currency varchar(3) not null check(currency in ('XOF','XAF','EUR','USD')),
 status text not null default 'created' check(status in ('created','requires_action','processing','succeeded','failed','canceled','refunded')),
 checkout_url text,
 confirmed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(provider_code,provider_transaction_ref),
 check((status in ('succeeded','refunded') and confirmed_at is not null) or (status not in ('succeeded','refunded') and confirmed_at is null))
);
create index marketplace_pact_payment_attempts_order_idx on public.marketplace_pact_payment_attempts(order_id,created_at desc);

create table public.marketplace_pact_entitlements (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references public.marketplace_pact_orders(id) on delete restrict,
 package_id uuid not null references public.marketplace_pact_packages(id) on delete restrict,
 buyer_organization_id uuid not null references public.organizations(id) on delete restrict,
 package_version text not null,
 status text not null default 'active' check(status in ('active','revoked','refunded')),
 granted_at timestamptz not null default now(),
 revoked_at timestamptz
);
create index marketplace_pact_entitlements_org_idx on public.marketplace_pact_entitlements(buyer_organization_id,package_id) where status='active';

create table public.marketplace_creator_ledger_entries (
 id uuid primary key default gen_random_uuid(),
 creator_user_id uuid not null references auth.users(id) on delete restrict,
 creator_organization_id uuid not null references public.organizations(id) on delete restrict,
 order_id uuid references public.marketplace_pact_orders(id) on delete restrict,
 entry_type text not null check(entry_type in ('sale_credit','refund_debit','payout_debit','adjustment_credit','adjustment_debit')),
 amount_minor bigint not null check(amount_minor<>0 and amount_minor between -9007199254740991 and 9007199254740991),
 currency varchar(3) not null check(currency in ('XOF','XAF','EUR','USD')),
 description text not null check(char_length(btrim(description)) between 2 and 240),
 created_at timestamptz not null default now(),
 unique(order_id,entry_type)
);
create index marketplace_creator_ledger_balance_idx on public.marketplace_creator_ledger_entries(creator_user_id,currency,created_at);

create table public.marketplace_provider_events (
 id uuid primary key default gen_random_uuid(),
 provider_code text not null check(provider_code in ('cinetpay','paydunya')),
 provider_event_id text not null check(char_length(provider_event_id) between 1 and 255),
 payment_attempt_id uuid references public.marketplace_pact_payment_attempts(id) on delete restrict,
 event_type text not null check(char_length(event_type) between 1 and 120),
 payload_sha256 text not null check(payload_sha256 ~ '^[a-f0-9]{64}$'),
 processed_at timestamptz,
 received_at timestamptz not null default now(),
 unique(provider_code,provider_event_id)
);

alter table public.marketplace_commerce_policy enable row level security;
alter table public.marketplace_pact_orders enable row level security;
alter table public.marketplace_pact_payment_attempts enable row level security;
alter table public.marketplace_pact_entitlements enable row level security;
alter table public.marketplace_creator_ledger_entries enable row level security;
alter table public.marketplace_provider_events enable row level security;
revoke all on public.marketplace_commerce_policy,public.marketplace_pact_orders,public.marketplace_pact_payment_attempts,public.marketplace_pact_entitlements,public.marketplace_creator_ledger_entries,public.marketplace_provider_events from anon,authenticated;
grant select on public.marketplace_pact_orders,public.marketplace_pact_entitlements,public.marketplace_creator_ledger_entries to authenticated;
create policy marketplace_orders_participant_read on public.marketplace_pact_orders for select to authenticated using(purchaser_user_id=auth.uid() or creator_user_id=auth.uid() or public.is_org_member(buyer_organization_id));
create policy marketplace_entitlement_buyer_read on public.marketplace_pact_entitlements for select to authenticated using(public.is_org_member(buyer_organization_id));
create policy marketplace_creator_ledger_owner_read on public.marketplace_creator_ledger_entries for select to authenticated using(creator_user_id=auth.uid());

create or replace function public.set_marketplace_pact_pricing(p_package_id uuid,p_pricing_model text,p_price_amount_minor bigint default null,p_price_currency text default null)
returns public.marketplace_pact_packages language plpgsql security definer set search_path=public as $$
declare v public.marketplace_pact_packages;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into v from public.marketplace_pact_packages where id=p_package_id for update;
 if not found or not public.can_manage_org(v.publisher_organization_id) then raise exception 'Publisher manager permission required' using errcode='42501'; end if;
 if v.status<>'published' then raise exception 'Only published packages can be repriced'; end if;
 if p_pricing_model='free' then
  update public.marketplace_pact_packages set pricing_model='free',price_amount_minor=null,price_currency=null where id=p_package_id returning * into v;
 elsif p_pricing_model='paid' and p_price_amount_minor between 1 and 9007199254740991 and upper(p_price_currency) in ('XOF','XAF','EUR','USD') then
  update public.marketplace_pact_packages set pricing_model='paid',price_amount_minor=p_price_amount_minor,price_currency=upper(p_price_currency) where id=p_package_id returning * into v;
 else raise exception 'Invalid marketplace price or currency'; end if;
 return v;
end; $$;
revoke all on function public.set_marketplace_pact_pricing(uuid,text,bigint,text) from public,anon;
grant execute on function public.set_marketplace_pact_pricing(uuid,text,bigint,text) to authenticated;

create or replace function public.create_marketplace_pact_order(p_package_id uuid,p_buyer_organization_id uuid,p_idempotency_key text)
returns public.marketplace_pact_orders language plpgsql security definer set search_path=public as $$
declare v public.marketplace_pact_packages; policy_row public.marketplace_commerce_policy; o public.marketplace_pact_orders; fee bigint;
begin
 if auth.uid() is null or not public.is_org_member(p_buyer_organization_id) then raise exception 'Active buyer organization membership required' using errcode='42501'; end if;
 if char_length(coalesce(p_idempotency_key,'')) not between 8 and 128 or p_idempotency_key !~ '^[A-Za-z0-9._:-]+$' then raise exception 'Invalid idempotency key'; end if;
 select * into v from public.marketplace_pact_packages where id=p_package_id and status='published' for share;
 if not found or v.pricing_model<>'paid' then raise exception 'Paid published package not found'; end if;
 if v.publisher_organization_id=p_buyer_organization_id then raise exception 'Cannot purchase your own organization package'; end if;
 select * into policy_row from public.marketplace_commerce_policy where singleton=true;
 if not found then raise exception 'Marketplace commission policy is not configured'; end if;
 select * into o from public.marketplace_pact_orders where buyer_organization_id=p_buyer_organization_id and idempotency_key=p_idempotency_key;
 if found then if o.package_id<>p_package_id then raise exception 'Idempotency key already used'; end if; return o; end if;
 fee:=round(v.price_amount_minor::numeric*policy_row.platform_fee_bps/10000)::bigint;
 insert into public.marketplace_pact_orders(package_id,buyer_organization_id,purchaser_user_id,creator_user_id,creator_organization_id,package_version,currency,gross_amount_minor,platform_fee_bps,platform_fee_minor,creator_receivable_minor,idempotency_key)
 values(p_package_id,p_buyer_organization_id,auth.uid(),v.publisher_user_id,v.publisher_organization_id,v.version,v.price_currency,v.price_amount_minor,policy_row.platform_fee_bps,fee,v.price_amount_minor-fee,p_idempotency_key) returning * into o;
 return o;
end; $$;
revoke all on function public.create_marketplace_pact_order(uuid,uuid,text) from public,anon;
grant execute on function public.create_marketplace_pact_order(uuid,uuid,text) to authenticated;

create or replace function public.register_marketplace_pact_payment_attempt(p_order_id uuid,p_provider_code text,p_idempotency_key text)
returns public.marketplace_pact_payment_attempts language plpgsql security definer set search_path=public as $$
declare o public.marketplace_pact_orders; a public.marketplace_pact_payment_attempts;
begin
 select * into o from public.marketplace_pact_orders where id=p_order_id for update;
 if not found or o.purchaser_user_id<>auth.uid() or not public.is_org_member(o.buyer_organization_id) then raise exception 'Order access denied' using errcode='42501'; end if;
 if o.status<>'pending' or o.expires_at<=now() then raise exception 'Order is not payable'; end if;
 if p_provider_code not in ('cinetpay','paydunya') or char_length(coalesce(p_idempotency_key,'')) not between 8 and 128 then raise exception 'Invalid provider attempt'; end if;
 select * into a from public.marketplace_pact_payment_attempts where idempotency_key=p_idempotency_key;
 if found then if a.order_id<>p_order_id then raise exception 'Idempotency key already used'; end if; return a; end if;
 insert into public.marketplace_pact_payment_attempts(order_id,provider_code,idempotency_key,amount_minor,currency)
 values(p_order_id,p_provider_code,p_idempotency_key,o.gross_amount_minor,o.currency) returning * into a;
 return a;
end; $$;
revoke all on function public.register_marketplace_pact_payment_attempt(uuid,text,text) from public,anon;
grant execute on function public.register_marketplace_pact_payment_attempt(uuid,text,text) to authenticated;

create or replace function public.confirm_marketplace_pact_payment(p_attempt_id uuid,p_provider_transaction_ref text,p_provider_event_id text,p_event_type text,p_payload_sha256 text)
returns uuid language plpgsql security definer set search_path=public as $$
declare a public.marketplace_pact_payment_attempts; o public.marketplace_pact_orders; event_row uuid; entitlement uuid;
begin
 select * into a from public.marketplace_pact_payment_attempts where id=p_attempt_id for update;
 if not found then raise exception 'Payment attempt not found'; end if;
 insert into public.marketplace_provider_events(provider_code,provider_event_id,payment_attempt_id,event_type,payload_sha256)
 values(a.provider_code,p_provider_event_id,p_attempt_id,p_event_type,p_payload_sha256)
 on conflict(provider_code,provider_event_id) do nothing returning id into event_row;
 if event_row is null then select id into entitlement from public.marketplace_pact_entitlements where order_id=a.order_id; return entitlement; end if;
 select * into o from public.marketplace_pact_orders where id=a.order_id for update;
 if a.status='succeeded' or o.status='paid' then update public.marketplace_provider_events set processed_at=now() where id=event_row; select id into entitlement from public.marketplace_pact_entitlements where order_id=o.id; return entitlement; end if;
 if o.status<>'pending' or o.expires_at<=now() or a.amount_minor<>o.gross_amount_minor or a.currency<>o.currency then raise exception 'Payment does not match a payable order'; end if;
 if char_length(coalesce(p_provider_transaction_ref,'')) not between 1 and 255 or char_length(coalesce(p_provider_event_id,'')) not between 1 and 255 or p_payload_sha256 !~ '^[a-f0-9]{64}$' then raise exception 'Invalid verified provider event'; end if;
 update public.marketplace_pact_payment_attempts set status='succeeded',provider_transaction_ref=p_provider_transaction_ref,confirmed_at=now(),updated_at=now() where id=p_attempt_id;
 update public.marketplace_pact_orders set status='paid',paid_at=now(),updated_at=now() where id=o.id;
 insert into public.marketplace_pact_entitlements(order_id,package_id,buyer_organization_id,package_version) values(o.id,o.package_id,o.buyer_organization_id,o.package_version) on conflict(order_id) do nothing;
 insert into public.marketplace_creator_ledger_entries(creator_user_id,creator_organization_id,order_id,entry_type,amount_minor,currency,description)
 values(o.creator_user_id,o.creator_organization_id,o.id,'sale_credit',o.creator_receivable_minor,o.currency,'Vente marketplace .pact '||o.package_version) on conflict(order_id,entry_type) do nothing;
 update public.marketplace_provider_events set processed_at=now() where id=event_row;
 select id into entitlement from public.marketplace_pact_entitlements where order_id=o.id; return entitlement;
end; $$;
revoke all on function public.confirm_marketplace_pact_payment(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.confirm_marketplace_pact_payment(uuid,text,text,text,text) to service_role;

create or replace function public.get_marketplace_creator_balance(p_currency text default 'XOF')
returns table(currency text,available_minor bigint,ledger_entries bigint) language plpgsql stable security definer set search_path=public as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 return query select upper(p_currency),coalesce(sum(e.amount_minor),0)::bigint,count(*)::bigint from public.marketplace_creator_ledger_entries e where e.creator_user_id=auth.uid() and e.currency=upper(p_currency);
end; $$;
revoke all on function public.get_marketplace_creator_balance(text) from public,anon;
grant execute on function public.get_marketplace_creator_balance(text) to authenticated;
comment on function public.confirm_marketplace_pact_payment(uuid,text,text,text,text) is 'Service-role-only settlement RPC; call only after webhook signature verification and provider status confirmation.';
