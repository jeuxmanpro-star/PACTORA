-- Commercial foundation for native .pact resources.
-- All existing listings remain free. Paid installation stays disabled until a
-- provider adapter verifies settlement and grants an entitlement server-side.

alter table public.marketplace_pact_packages
  add column if not exists pricing_model text not null default 'free',
  add column if not exists price_minor bigint not null default 0,
  add column if not exists currency text not null default 'XOF';

alter table public.marketplace_pact_packages
  drop constraint if exists marketplace_pact_packages_pricing_check;
alter table public.marketplace_pact_packages
  add constraint marketplace_pact_packages_pricing_check check (
    pricing_model in ('free','one_time')
    and price_minor >= 0
    and currency ~ '^[A-Z]{3}$'
    and ((pricing_model = 'free' and price_minor = 0)
      or (pricing_model = 'one_time' and price_minor > 0))
  );

create table if not exists public.marketplace_pact_orders (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.marketplace_pact_packages(id) on delete restrict,
  package_version text not null,
  buyer_organization_id uuid not null references public.organizations(id) on delete restrict,
  buyer_user_id uuid not null references auth.users(id) on delete restrict,
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  pricing_model text not null check (pricing_model = 'one_time'),
  gross_amount_minor bigint not null check (gross_amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  platform_fee_bps integer not null check (platform_fee_bps between 0 and 10000),
  platform_fee_minor bigint not null check (platform_fee_minor >= 0),
  processor_fee_minor bigint not null default 0 check (processor_fee_minor >= 0),
  processor_fee_payer text not null check (processor_fee_payer in ('platform','creator','buyer')),
  buyer_charge_minor bigint not null check (buyer_charge_minor > 0),
  creator_receivable_minor bigint not null check (creator_receivable_minor >= 0),
  platform_net_minor bigint not null,
  status text not null default 'pending'
    check (status in ('pending','processing','paid','failed','cancelled','partially_refunded','refunded')),
  payment_provider text,
  provider_reference text,
  idempotency_key text not null check (char_length(idempotency_key) between 16 and 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (buyer_user_id, idempotency_key),
  check (platform_net_minor = platform_fee_minor - case when processor_fee_payer = 'platform' then processor_fee_minor else 0 end),
  check (creator_receivable_minor = gross_amount_minor - platform_fee_minor - case when processor_fee_payer = 'creator' then processor_fee_minor else 0 end),
  check (buyer_charge_minor = gross_amount_minor + case when processor_fee_payer = 'buyer' then processor_fee_minor else 0 end)
);
create index if not exists marketplace_pact_orders_buyer_idx
  on public.marketplace_pact_orders(buyer_organization_id, created_at desc);
create index if not exists marketplace_pact_orders_creator_idx
  on public.marketplace_pact_orders(creator_user_id, created_at desc);
create unique index if not exists marketplace_pact_orders_provider_reference_idx
  on public.marketplace_pact_orders(payment_provider, provider_reference)
  where provider_reference is not null;
alter table public.marketplace_pact_orders enable row level security;
revoke all on public.marketplace_pact_orders from anon, authenticated;
grant select on public.marketplace_pact_orders to authenticated;
create policy marketplace_pact_orders_read_participants on public.marketplace_pact_orders
  for select to authenticated using (
    buyer_user_id = auth.uid()
    or creator_user_id = auth.uid()
    or public.is_org_member(buyer_organization_id)
  );

create table if not exists public.marketplace_pact_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.marketplace_pact_orders(id) on delete restrict,
  provider text not null check (provider in ('cinetpay','paydunya')),
  idempotency_key text not null check (char_length(idempotency_key) between 16 and 128),
  provider_reference text,
  status text not null default 'created'
    check (status in ('created','pending','succeeded','failed','expired','cancelled')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  provider_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(order_id, idempotency_key)
);
create unique index if not exists marketplace_pact_payment_attempts_provider_ref_idx
  on public.marketplace_pact_payment_attempts(provider, provider_reference)
  where provider_reference is not null;
alter table public.marketplace_pact_payment_attempts enable row level security;
revoke all on public.marketplace_pact_payment_attempts from anon, authenticated;
grant all on public.marketplace_pact_payment_attempts to service_role;

create table if not exists public.marketplace_pact_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('cinetpay','paydunya')),
  provider_event_id text not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[a-f0-9]{64}$'),
  order_id uuid references public.marketplace_pact_orders(id) on delete restrict,
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique(provider, provider_event_id)
);
alter table public.marketplace_pact_provider_events enable row level security;
revoke all on public.marketplace_pact_provider_events from anon, authenticated;
grant all on public.marketplace_pact_provider_events to service_role;

create table if not exists public.marketplace_pact_entitlements (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.marketplace_pact_packages(id) on delete restrict,
  buyer_organization_id uuid not null references public.organizations(id) on delete restrict,
  granted_to_user_id uuid not null references auth.users(id) on delete restrict,
  order_id uuid unique references public.marketplace_pact_orders(id) on delete restrict,
  granted_version text not null,
  entitlement_type text not null default 'purchase' check (entitlement_type in ('purchase','complimentary','license_grant')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique(package_id, buyer_organization_id)
);
create index if not exists marketplace_pact_entitlements_user_idx
  on public.marketplace_pact_entitlements(granted_to_user_id, granted_at desc);
alter table public.marketplace_pact_entitlements enable row level security;
revoke all on public.marketplace_pact_entitlements from anon, authenticated;
grant select on public.marketplace_pact_entitlements to authenticated;
grant all on public.marketplace_pact_entitlements to service_role;
create policy marketplace_pact_entitlements_read_org on public.marketplace_pact_entitlements
  for select to authenticated using (public.is_org_member(buyer_organization_id));

create table if not exists public.marketplace_pact_ledger_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.marketplace_pact_orders(id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'posted' check (status in ('posted','reversed')),
  created_at timestamptz not null default now()
);
create table if not exists public.marketplace_pact_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.marketplace_pact_ledger_transactions(id) on delete restrict,
  account_code text not null check (account_code in ('processor_clearing','creator_payable','platform_revenue','processor_fee_expense','refunds_payable')),
  direction text not null check (direction in ('debit','credit')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now()
);
create index if not exists marketplace_pact_ledger_entries_transaction_idx
  on public.marketplace_pact_ledger_entries(transaction_id);
alter table public.marketplace_pact_ledger_transactions enable row level security;
alter table public.marketplace_pact_ledger_entries enable row level security;
revoke all on public.marketplace_pact_ledger_transactions from anon, authenticated;
revoke all on public.marketplace_pact_ledger_entries from anon, authenticated;
grant all on public.marketplace_pact_ledger_transactions to service_role;
grant all on public.marketplace_pact_ledger_entries to service_role;

create or replace function public.assert_marketplace_pact_ledger_balanced()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_transaction_id uuid; v_debits numeric; v_credits numeric; v_currencies integer;
begin
  v_transaction_id := coalesce(new.transaction_id, old.transaction_id);
  select coalesce(sum(amount_minor) filter (where direction='debit'),0),
         coalesce(sum(amount_minor) filter (where direction='credit'),0),
         count(distinct currency)
    into v_debits, v_credits, v_currencies
    from public.marketplace_pact_ledger_entries
   where transaction_id=v_transaction_id;
  if v_debits=0 or v_debits<>v_credits or v_currencies<>1 then
    raise exception 'Marketplace ledger transaction must balance in one currency';
  end if;
  return null;
end;
$$;
drop trigger if exists marketplace_pact_ledger_balance_check on public.marketplace_pact_ledger_entries;
create constraint trigger marketplace_pact_ledger_balance_check
  after insert or update or delete on public.marketplace_pact_ledger_entries
  deferrable initially deferred for each row
  execute function public.assert_marketplace_pact_ledger_balanced();

comment on column public.marketplace_pact_packages.pricing_model is
  'Paid checkout remains unavailable until a verified provider settlement grants an entitlement.';
comment on table public.marketplace_pact_ledger_entries is
  'Append-only double-entry settlement journal. Mutations are restricted to trusted server role.';
