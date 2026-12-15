-- PACTORA platform billing core.
-- This ledger belongs to PACTORA itself; it is deliberately separate from tenant sales,
-- expenses, refunds and cash accounts. Provider events are trusted only after verification.

create table public.platform_billing_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  is_active boolean not null default false,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_billing_plans_code check (code ~ '^[a-z][a-z0-9_-]{1,39}$'),
  constraint platform_billing_plans_name check (char_length(btrim(name)) between 2 and 120),
  constraint platform_billing_plans_description check (description is null or char_length(description) <= 2000),
  constraint platform_billing_plans_display_order check (display_order between 0 and 10000)
);

create table public.platform_billing_prices (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.platform_billing_plans(id) on delete restrict,
  currency varchar(3) not null,
  amount_minor bigint not null,
  billing_interval text not null,
  interval_count smallint not null default 1,
  version integer not null default 1,
  is_active boolean not null default false,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  created_at timestamptz not null default now(),
  constraint platform_billing_prices_currency check (currency ~ '^[A-Z]{3}$'),
  constraint platform_billing_prices_amount check (amount_minor between 0 and 9007199254740991),
  constraint platform_billing_prices_interval check (billing_interval in ('month', 'year', 'one_time')),
  constraint platform_billing_prices_interval_count check (
    (billing_interval = 'one_time' and interval_count = 1)
    or (billing_interval = 'month' and interval_count between 1 and 12)
    or (billing_interval = 'year' and interval_count between 1 and 5)
  ),
  constraint platform_billing_prices_version check (version > 0),
  constraint platform_billing_prices_dates check (valid_until is null or valid_until > valid_from),
  constraint platform_billing_prices_version_unique unique (
    plan_id, currency, billing_interval, interval_count, version
  ),
  constraint platform_billing_prices_id_plan_unique unique (id, plan_id)
);
create index platform_billing_prices_catalog_idx
  on public.platform_billing_prices (plan_id, currency, billing_interval, valid_from desc)
  where is_active;

create or replace function public.guard_platform_billing_price_version()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.plan_id is distinct from old.plan_id
     or new.currency is distinct from old.currency
     or new.amount_minor is distinct from old.amount_minor
     or new.billing_interval is distinct from old.billing_interval
     or new.interval_count is distinct from old.interval_count
     or new.version is distinct from old.version
     or new.valid_from is distinct from old.valid_from
     or new.created_at is distinct from old.created_at then
    raise exception 'Published price terms are immutable; create a new price version'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_billing_price_version() from public;
create trigger platform_billing_prices_version_guard
before update on public.platform_billing_prices
for each row execute function public.guard_platform_billing_price_version();

create table public.platform_billing_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete restrict,
  billing_email text not null,
  legal_name text not null,
  country_code varchar(2) not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_billing_accounts_email check (
    char_length(billing_email) between 3 and 254
    and billing_email = lower(btrim(billing_email))
    and billing_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  constraint platform_billing_accounts_legal_name check (char_length(btrim(legal_name)) between 2 and 180),
  constraint platform_billing_accounts_country check (country_code ~ '^[A-Z]{2}$'),
  constraint platform_billing_accounts_id_org_unique unique (id, organization_id)
);

create table public.platform_subscriptions (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null references public.platform_billing_accounts(id) on delete restrict,
  price_id uuid not null references public.platform_billing_prices(id) on delete restrict,
  status text not null default 'incomplete',
  current_period_start timestamptz,
  current_period_end timestamptz,
  trial_start timestamptz,
  trial_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  ended_at timestamptz,
  provider_code text,
  provider_subscription_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_subscriptions_status check (status in (
    'incomplete', 'trialing', 'active', 'past_due', 'paused',
    'cancel_at_period_end', 'canceled', 'expired'
  )),
  constraint platform_subscriptions_period_pair check (
    (current_period_start is null and current_period_end is null)
    or (current_period_start is not null and current_period_end > current_period_start)
  ),
  constraint platform_subscriptions_trial_pair check (
    (trial_start is null and trial_end is null)
    or (trial_start is not null and trial_end > trial_start)
  ),
  constraint platform_subscriptions_active_period check (
    status not in ('trialing', 'active', 'past_due', 'paused', 'cancel_at_period_end')
    or (current_period_start is not null and current_period_end > current_period_start)
  ),
  constraint platform_subscriptions_trial_state check (
    status <> 'trialing' or (trial_start is not null and trial_end > trial_start)
  ),
  constraint platform_subscriptions_cancel_state check (
    (status = 'cancel_at_period_end' and cancel_at_period_end)
    or (status <> 'cancel_at_period_end' and not cancel_at_period_end)
  ),
  constraint platform_subscriptions_provider_code check (
    provider_code is null or provider_code ~ '^[a-z][a-z0-9_]{1,39}$'
  ),
  constraint platform_subscriptions_provider_ref check (
    provider_subscription_ref is null or char_length(provider_subscription_ref) between 1 and 255
  ),
  constraint platform_subscriptions_id_account_unique unique (id, billing_account_id)
);
create unique index platform_subscriptions_provider_ref_unique
  on public.platform_subscriptions (provider_code, provider_subscription_ref)
  where provider_subscription_ref is not null;
create unique index platform_subscriptions_one_open_per_account
  on public.platform_subscriptions (billing_account_id)
  where status in ('incomplete', 'trialing', 'active', 'past_due', 'paused', 'cancel_at_period_end');
create index platform_subscriptions_account_history_idx
  on public.platform_subscriptions (billing_account_id, created_at desc);

create table public.platform_billing_invoices (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null references public.platform_billing_accounts(id) on delete restrict,
  subscription_id uuid,
  invoice_number text not null,
  currency varchar(3) not null,
  subtotal_minor bigint not null,
  tax_minor bigint not null default 0,
  total_minor bigint not null,
  status text not null default 'draft',
  issue_date date,
  due_date date,
  period_start timestamptz,
  period_end timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_billing_invoices_subscription_fk
    foreign key (subscription_id, billing_account_id)
    references public.platform_subscriptions(id, billing_account_id) on delete restrict,
  constraint platform_billing_invoices_number check (char_length(btrim(invoice_number)) between 1 and 80),
  constraint platform_billing_invoices_currency check (currency ~ '^[A-Z]{3}$'),
  constraint platform_billing_invoices_amounts check (
    subtotal_minor between 0 and 9007199254740991
    and tax_minor between 0 and 9007199254740991
    and total_minor = subtotal_minor + tax_minor
    and total_minor <= 9007199254740991
  ),
  constraint platform_billing_invoices_status check (status in ('draft', 'open', 'paid', 'void', 'uncollectible')),
  constraint platform_billing_invoices_dates check (due_date is null or issue_date is null or due_date >= issue_date),
  constraint platform_billing_invoices_period_pair check (
    (period_start is null and period_end is null)
    or (period_start is not null and period_end > period_start)
  ),
  constraint platform_billing_invoices_paid_pair check (
    (status = 'paid' and paid_at is not null)
    or (status <> 'paid' and paid_at is null)
  ),
  constraint platform_billing_invoices_account_number_unique unique (billing_account_id, invoice_number),
  constraint platform_billing_invoices_id_account_currency_unique unique (id, billing_account_id, currency)
);
create index platform_billing_invoices_account_history_idx
  on public.platform_billing_invoices (billing_account_id, created_at desc);
create index platform_billing_invoices_due_idx
  on public.platform_billing_invoices (status, due_date)
  where status in ('open', 'uncollectible');

create table public.platform_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null,
  invoice_id uuid not null,
  provider_code text not null,
  provider_transaction_ref text,
  idempotency_key text not null unique,
  amount_minor bigint not null,
  currency varchar(3) not null,
  status text not null default 'created',
  failure_code text,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_payment_attempts_invoice_fk
    foreign key (invoice_id, billing_account_id, currency)
    references public.platform_billing_invoices(id, billing_account_id, currency) on delete restrict,
  constraint platform_payment_attempts_provider check (provider_code ~ '^[a-z][a-z0-9_]{1,39}$'),
  constraint platform_payment_attempts_provider_ref check (
    provider_transaction_ref is null or char_length(provider_transaction_ref) between 1 and 255
  ),
  constraint platform_payment_attempts_idempotency check (
    char_length(idempotency_key) between 8 and 128
    and idempotency_key ~ '^[A-Za-z0-9._:-]+$'
  ),
  constraint platform_payment_attempts_amount check (amount_minor between 1 and 9007199254740991),
  constraint platform_payment_attempts_status check (status in (
    'created', 'requires_action', 'processing', 'succeeded',
    'failed', 'canceled', 'partially_refunded', 'refunded'
  )),
  constraint platform_payment_attempts_confirmation check (
    (status in ('succeeded', 'partially_refunded', 'refunded') and confirmed_at is not null)
    or (status not in ('succeeded', 'partially_refunded', 'refunded') and confirmed_at is null)
  ),
  constraint platform_payment_attempts_id_account_unique unique (id, billing_account_id)
);
create unique index platform_payment_attempts_provider_ref_unique
  on public.platform_payment_attempts (provider_code, provider_transaction_ref)
  where provider_transaction_ref is not null;
create index platform_payment_attempts_invoice_idx
  on public.platform_payment_attempts (invoice_id, created_at desc);
create unique index platform_payment_attempts_one_pending_per_invoice
  on public.platform_payment_attempts (invoice_id)
  where status in ('created', 'requires_action', 'processing');
create unique index platform_payment_attempts_one_settled_per_invoice
  on public.platform_payment_attempts (invoice_id)
  where status in ('succeeded', 'partially_refunded', 'refunded');

create table public.platform_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider_code text not null,
  provider_event_id text not null,
  event_type text not null,
  event_data jsonb not null default '{}'::jsonb,
  payload_sha256 text not null,
  processing_status text not null default 'received',
  signature_verified_at timestamptz not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  attempt_count integer not null default 0,
  failure_code text,
  constraint platform_provider_events_provider check (provider_code ~ '^[a-z][a-z0-9_]{1,39}$'),
  constraint platform_provider_events_id check (char_length(provider_event_id) between 1 and 255),
  constraint platform_provider_events_type check (char_length(event_type) between 1 and 160),
  constraint platform_provider_events_data check (
    jsonb_typeof(event_data) = 'object' and pg_column_size(event_data) <= 65536
  ),
  constraint platform_provider_events_hash check (payload_sha256 ~ '^[a-f0-9]{64}$'),
  constraint platform_provider_events_status check (
    processing_status in ('received', 'processing', 'processed', 'failed', 'ignored')
  ),
  constraint platform_provider_events_processed_pair check (
    (processing_status = 'processed' and processed_at is not null)
    or (processing_status <> 'processed' and processed_at is null)
  ),
  constraint platform_provider_events_attempt_count check (attempt_count between 0 and 1000),
  constraint platform_provider_events_unique unique (provider_code, provider_event_id)
);
create index platform_provider_events_pending_idx
  on public.platform_provider_events (received_at)
  where processing_status in ('received', 'failed');

create table public.platform_billing_audit_events (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null,
  organization_id uuid not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint platform_billing_audit_account_fk
    foreign key (billing_account_id, organization_id)
    references public.platform_billing_accounts(id, organization_id) on delete restrict,
  constraint platform_billing_audit_event_type check (char_length(event_type) between 1 and 120),
  constraint platform_billing_audit_entity_type check (char_length(entity_type) between 1 and 80),
  constraint platform_billing_audit_metadata check (jsonb_typeof(metadata) = 'object')
);
create index platform_billing_audit_account_history_idx
  on public.platform_billing_audit_events (billing_account_id, created_at desc);

create or replace function public.set_platform_billing_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.set_platform_billing_updated_at() from public;

create trigger platform_billing_accounts_updated_at
before update on public.platform_billing_accounts
for each row execute function public.set_platform_billing_updated_at();
create trigger platform_subscriptions_updated_at
before update on public.platform_subscriptions
for each row execute function public.set_platform_billing_updated_at();
create trigger platform_billing_invoices_updated_at
before update on public.platform_billing_invoices
for each row execute function public.set_platform_billing_updated_at();
create trigger platform_payment_attempts_updated_at
before update on public.platform_payment_attempts
for each row execute function public.set_platform_billing_updated_at();

create or replace function public.guard_platform_subscription_insert()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.status <> 'incomplete'
     or new.current_period_start is not null
     or new.current_period_end is not null
     or new.trial_start is not null
     or new.trial_end is not null
     or new.cancel_at_period_end
     or new.canceled_at is not null
     or new.ended_at is not null then
    raise exception 'New platform subscriptions must begin incomplete and without an active period'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_subscription_insert() from public;
create trigger platform_subscriptions_insert_guard
before insert on public.platform_subscriptions
for each row execute function public.guard_platform_subscription_insert();

create or replace function public.guard_platform_billing_invoice_insert()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.status <> 'draft' or new.paid_at is not null then
    raise exception 'New platform invoices must begin as unpaid drafts'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_billing_invoice_insert() from public;
create trigger platform_billing_invoices_insert_guard
before insert on public.platform_billing_invoices
for each row execute function public.guard_platform_billing_invoice_insert();

create or replace function public.guard_platform_subscription_transition()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  has_paid_period boolean;
begin
  if new.billing_account_id is distinct from old.billing_account_id
     or new.price_id is distinct from old.price_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Subscription identity and agreed price are immutable'
      using errcode = '23514';
  end if;

  if new.status = old.status
     and new.current_period_start is not distinct from old.current_period_start
     and new.current_period_end is not distinct from old.current_period_end then
    return new;
  end if;

  if new.status is distinct from old.status and not (
    (old.status = 'incomplete' and new.status in ('trialing', 'active', 'canceled', 'expired'))
    or (old.status = 'trialing' and new.status in ('active', 'past_due', 'paused', 'cancel_at_period_end', 'canceled', 'expired'))
    or (old.status = 'active' and new.status in ('past_due', 'paused', 'cancel_at_period_end', 'canceled'))
    or (old.status = 'past_due' and new.status in ('active', 'paused', 'cancel_at_period_end', 'canceled', 'expired'))
    or (old.status = 'paused' and new.status in ('active', 'past_due', 'cancel_at_period_end', 'canceled', 'expired'))
    or (old.status = 'cancel_at_period_end' and new.status in ('active', 'canceled', 'expired'))
  ) then
    raise exception 'Invalid platform subscription status transition: % -> %', old.status, new.status
      using errcode = '23514';
  end if;

  if new.status = 'active' and (
    old.status is distinct from 'active'
    or new.current_period_start is distinct from old.current_period_start
    or new.current_period_end is distinct from old.current_period_end
  ) then
    select exists (
      select 1
      from public.platform_billing_invoices i
      where i.subscription_id = old.id
        and i.billing_account_id = old.billing_account_id
        and i.status = 'paid'
        and i.period_start = new.current_period_start
        and i.period_end = new.current_period_end
    ) into has_paid_period;

    if not has_paid_period then
      raise exception 'An active subscription period requires a paid platform invoice for that exact period'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_subscription_transition() from public;
create trigger platform_subscriptions_transition_guard
before update on public.platform_subscriptions
for each row execute function public.guard_platform_subscription_transition();

create or replace function public.guard_platform_payment_attempt_transition()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  invoice_status text;
  invoice_total bigint;
begin
  if new.billing_account_id is distinct from old.billing_account_id
     or new.invoice_id is distinct from old.invoice_id
     or new.provider_code is distinct from old.provider_code
     or new.idempotency_key is distinct from old.idempotency_key
     or new.amount_minor is distinct from old.amount_minor
     or new.currency is distinct from old.currency
     or new.created_at is distinct from old.created_at then
    raise exception 'Payment attempt identity and amount are immutable'
      using errcode = '23514';
  end if;

  if old.provider_transaction_ref is not null
     and new.provider_transaction_ref is distinct from old.provider_transaction_ref then
    raise exception 'Provider transaction reference is immutable once assigned'
      using errcode = '23514';
  end if;

  if new.status = old.status then return new; end if;
  if not (
    (old.status = 'created' and new.status in ('requires_action', 'processing', 'succeeded', 'failed', 'canceled'))
    or (old.status = 'requires_action' and new.status in ('processing', 'succeeded', 'failed', 'canceled'))
    or (old.status = 'processing' and new.status in ('succeeded', 'failed', 'canceled'))
    or (old.status = 'succeeded' and new.status in ('partially_refunded', 'refunded'))
    or (old.status = 'partially_refunded' and new.status = 'refunded')
  ) then
    raise exception 'Invalid platform payment attempt status transition: % -> %', old.status, new.status
      using errcode = '23514';
  end if;

  if new.status = 'succeeded' then
    select i.status, i.total_minor
      into invoice_status, invoice_total
    from public.platform_billing_invoices i
    where i.id = old.invoice_id
      and i.billing_account_id = old.billing_account_id
      and i.currency = old.currency
    for update;

    if not found or invoice_status <> 'open' or invoice_total <> new.amount_minor then
      raise exception 'Payment can settle only an open invoice for its exact outstanding amount'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_payment_attempt_transition() from public;
create trigger platform_payment_attempts_transition_guard
before update on public.platform_payment_attempts
for each row execute function public.guard_platform_payment_attempt_transition();

create or replace function public.guard_platform_payment_attempt_insert()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  invoice_status text;
  invoice_total bigint;
begin
  if new.status <> 'created' or new.confirmed_at is not null then
    raise exception 'New platform payment attempts must begin in created state'
      using errcode = '23514';
  end if;

  select i.status, i.total_minor
    into invoice_status, invoice_total
  from public.platform_billing_invoices i
  where i.id = new.invoice_id
    and i.billing_account_id = new.billing_account_id
    and i.currency = new.currency
  for update;

  if not found or invoice_status <> 'open' or invoice_total <> new.amount_minor then
    raise exception 'Payment attempt must match the exact amount of an open platform invoice'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_payment_attempt_insert() from public;
create trigger platform_payment_attempts_insert_guard
before insert on public.platform_payment_attempts
for each row execute function public.guard_platform_payment_attempt_insert();

create or replace function public.guard_platform_billing_invoice_update()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.billing_account_id is distinct from old.billing_account_id
     or new.invoice_number is distinct from old.invoice_number
     or new.currency is distinct from old.currency
     or new.created_at is distinct from old.created_at then
    raise exception 'Platform invoice identity is immutable'
      using errcode = '23514';
  end if;

  if old.status <> 'draft' and (
    new.subscription_id is distinct from old.subscription_id
    or new.subtotal_minor is distinct from old.subtotal_minor
    or new.tax_minor is distinct from old.tax_minor
    or new.total_minor is distinct from old.total_minor
    or new.issue_date is distinct from old.issue_date
    or new.due_date is distinct from old.due_date
    or new.period_start is distinct from old.period_start
    or new.period_end is distinct from old.period_end
  ) then
    raise exception 'Issued platform invoice terms are immutable'
      using errcode = '23514';
  end if;

  if new.status = old.status then return new; end if;
  if not (
    (old.status = 'draft' and new.status in ('open', 'void'))
    or (old.status = 'open' and new.status in ('paid', 'void', 'uncollectible'))
    or (old.status = 'uncollectible' and new.status in ('open', 'paid', 'void'))
  ) then
    raise exception 'Invalid platform invoice status transition: % -> %', old.status, new.status
      using errcode = '23514';
  end if;

  if new.status = 'paid' and not exists (
    select 1 from public.platform_payment_attempts p
    where p.invoice_id = old.id
      and p.billing_account_id = old.billing_account_id
      and p.status in ('succeeded', 'partially_refunded', 'refunded')
      and p.amount_minor = old.total_minor
  ) then
    raise exception 'A platform invoice requires a confirmed payment attempt before settlement'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_billing_invoice_update() from public;
create trigger platform_billing_invoices_update_guard
before update on public.platform_billing_invoices
for each row execute function public.guard_platform_billing_invoice_update();

create or replace function public.settle_platform_invoice_after_payment()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'succeeded' and old.status is distinct from new.status then
    update public.platform_billing_invoices
    set status = 'paid', paid_at = coalesce(new.confirmed_at, now())
    where id = new.invoice_id
      and billing_account_id = new.billing_account_id
      and status = 'open';
  end if;
  return new;
end;
$$;
revoke all on function public.settle_platform_invoice_after_payment() from public;
create trigger platform_payment_attempts_settle_invoice
after update of status on public.platform_payment_attempts
for each row execute function public.settle_platform_invoice_after_payment();

create or replace function public.guard_platform_provider_event_insert()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.processing_status <> 'received'
     or new.processed_at is not null
     or new.attempt_count <> 0 then
    raise exception 'Verified provider events must enter the inbox as received'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_provider_event_insert() from public;
create trigger platform_provider_events_insert_guard
before insert on public.platform_provider_events
for each row execute function public.guard_platform_provider_event_insert();

create or replace function public.guard_platform_provider_event_update()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.provider_code is distinct from old.provider_code
     or new.provider_event_id is distinct from old.provider_event_id
     or new.event_type is distinct from old.event_type
     or new.event_data is distinct from old.event_data
     or new.payload_sha256 is distinct from old.payload_sha256
     or new.signature_verified_at is distinct from old.signature_verified_at
     or new.received_at is distinct from old.received_at then
    raise exception 'Verified provider event evidence is immutable'
      using errcode = '23514';
  end if;

  if new.attempt_count < old.attempt_count
     or new.attempt_count > old.attempt_count + 1 then
    raise exception 'Provider event attempt counter must advance by at most one'
      using errcode = '23514';
  end if;

  if new.processing_status is distinct from old.processing_status then
    if not (
      (old.processing_status = 'received' and new.processing_status in ('processing', 'ignored'))
      or (old.processing_status = 'processing' and new.processing_status in ('processed', 'failed', 'ignored'))
      or (old.processing_status = 'failed' and new.processing_status in ('processing', 'ignored'))
    ) then
      raise exception 'Invalid provider event processing transition: % -> %',
        old.processing_status, new.processing_status
        using errcode = '23514';
    end if;
  end if;

  if new.processing_status = 'processing'
     and old.processing_status in ('received', 'failed')
     and new.attempt_count <> old.attempt_count + 1 then
    raise exception 'Starting a provider event processing attempt must increment its counter'
      using errcode = '23514';
  end if;

  if new.processing_status <> 'processing'
     and new.attempt_count <> old.attempt_count then
    raise exception 'Provider event attempt counter changes only when processing starts'
      using errcode = '23514';
  end if;

  return new;
end;
$$;
revoke all on function public.guard_platform_provider_event_update() from public;
create trigger platform_provider_events_evidence_guard
before update on public.platform_provider_events
for each row execute function public.guard_platform_provider_event_update();

create or replace function public.upsert_platform_billing_account(
  target_organization_id uuid,
  target_billing_email text,
  target_legal_name text,
  target_country_code text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  account_id uuid;
  normalized_email text := lower(btrim(target_billing_email));
  normalized_legal_name text := btrim(target_legal_name);
  normalized_country text := upper(btrim(target_country_code));
  changed_fields jsonb := '[]'::jsonb;
  existing_account public.platform_billing_accounts%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.is_org_admin(target_organization_id) then
    raise exception 'Organization administrator required to manage billing identity'
      using errcode = '42501';
  end if;
  if normalized_email is null
     or char_length(normalized_email) not between 3 and 254
     or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or normalized_legal_name is null
     or char_length(normalized_legal_name) not between 2 and 180
     or normalized_country !~ '^[A-Z]{2}$' then
    raise exception 'Invalid platform billing identity'
      using errcode = '22023';
  end if;

  select * into existing_account
  from public.platform_billing_accounts
  where organization_id = target_organization_id
  for update;

  if found then
    account_id := existing_account.id;
    if existing_account.billing_email is distinct from normalized_email then
      changed_fields := changed_fields || '"billing_email"'::jsonb;
    end if;
    if existing_account.legal_name is distinct from normalized_legal_name then
      changed_fields := changed_fields || '"legal_name"'::jsonb;
    end if;
    if existing_account.country_code is distinct from normalized_country then
      changed_fields := changed_fields || '"country_code"'::jsonb;
    end if;

    if jsonb_array_length(changed_fields) = 0 then
      return account_id;
    end if;

    update public.platform_billing_accounts
    set billing_email = normalized_email,
        legal_name = normalized_legal_name,
        country_code = normalized_country,
        updated_by = actor_id
    where id = account_id;
  else
    insert into public.platform_billing_accounts (
      organization_id, billing_email, legal_name, country_code, created_by, updated_by
    ) values (
      target_organization_id, normalized_email, normalized_legal_name, normalized_country, actor_id, actor_id
    )
    returning id into account_id;
    changed_fields := '["billing_email", "legal_name", "country_code"]'::jsonb;
  end if;

  insert into public.platform_billing_audit_events (
    billing_account_id, organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
  ) values (
    account_id, target_organization_id, actor_id, 'platform_billing.account_updated',
    'platform_billing_account', account_id,
    jsonb_build_object('changed_fields', changed_fields)
  );

  return account_id;
end;
$$;
revoke all on function public.upsert_platform_billing_account(uuid, text, text, text) from public, anon;
grant execute on function public.upsert_platform_billing_account(uuid, text, text, text) to authenticated;

create or replace function public.record_platform_billing_audit_event()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  target_account_id uuid := new.billing_account_id;
  target_organization_id uuid;
  target_actor_id uuid := nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  target_event_type text;
  target_entity_type text;
  target_entity_id uuid := new.id;
  target_metadata jsonb := '{}'::jsonb;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    if tg_table_name <> 'platform_subscriptions' then
      return new;
    end if;
    if new.current_period_start is not distinct from old.current_period_start
       and new.current_period_end is not distinct from old.current_period_end then
      return new;
    end if;
  end if;

  if tg_table_name = 'platform_subscriptions' then
    target_event_type := case
      when tg_op = 'INSERT' then 'platform_billing.subscription_created'
      when new.status is distinct from old.status then 'platform_billing.subscription_status_changed'
      else 'platform_billing.subscription_period_changed'
    end;
    target_entity_type := 'platform_subscription';
    target_metadata := jsonb_build_object(
      'status', new.status,
      'price_id', new.price_id,
      'period_start', new.current_period_start,
      'period_end', new.current_period_end
    );
  elsif tg_table_name = 'platform_billing_invoices' then
    target_event_type := case when tg_op = 'INSERT'
      then 'platform_billing.invoice_created'
      else 'platform_billing.invoice_status_changed' end;
    target_entity_type := 'platform_billing_invoice';
    target_metadata := jsonb_build_object(
      'status', new.status,
      'invoice_number', new.invoice_number,
      'currency', new.currency,
      'total_minor', new.total_minor
    );
  elsif tg_table_name = 'platform_payment_attempts' then
    target_event_type := case when tg_op = 'INSERT'
      then 'platform_billing.payment_attempt_created'
      else 'platform_billing.payment_attempt_status_changed' end;
    target_entity_type := 'platform_payment_attempt';
    target_metadata := jsonb_build_object(
      'status', new.status,
      'invoice_id', new.invoice_id,
      'provider_code', new.provider_code,
      'currency', new.currency,
      'amount_minor', new.amount_minor
    );
  else
    raise exception 'Unsupported platform billing audit source' using errcode = '22023';
  end if;

  select a.organization_id into target_organization_id
  from public.platform_billing_accounts a
  where a.id = target_account_id;

  if target_organization_id is null then
    raise exception 'Platform billing account not found for audit event' using errcode = '23503';
  end if;

  insert into public.platform_billing_audit_events (
    billing_account_id, organization_id, actor_user_id,
    event_type, entity_type, entity_id, metadata
  ) values (
    target_account_id, target_organization_id, target_actor_id,
    target_event_type, target_entity_type, target_entity_id, target_metadata
  );

  return new;
end;
$$;
revoke all on function public.record_platform_billing_audit_event() from public;

create trigger platform_subscriptions_audit
after insert or update on public.platform_subscriptions
for each row execute function public.record_platform_billing_audit_event();
create trigger platform_billing_invoices_audit
after insert or update of status on public.platform_billing_invoices
for each row execute function public.record_platform_billing_audit_event();
create trigger platform_payment_attempts_audit
after insert or update of status on public.platform_payment_attempts
for each row execute function public.record_platform_billing_audit_event();

alter table public.platform_billing_plans enable row level security;
alter table public.platform_billing_prices enable row level security;
alter table public.platform_billing_accounts enable row level security;
alter table public.platform_subscriptions enable row level security;
alter table public.platform_billing_invoices enable row level security;
alter table public.platform_payment_attempts enable row level security;
alter table public.platform_provider_events enable row level security;
alter table public.platform_billing_audit_events enable row level security;

revoke all on public.platform_billing_plans, public.platform_billing_prices,
  public.platform_billing_accounts, public.platform_subscriptions,
  public.platform_billing_invoices, public.platform_payment_attempts,
  public.platform_provider_events, public.platform_billing_audit_events
from anon, authenticated;

grant select on public.platform_billing_plans, public.platform_billing_prices to anon, authenticated;
grant select on public.platform_billing_accounts, public.platform_subscriptions,
  public.platform_billing_invoices, public.platform_payment_attempts,
  public.platform_billing_audit_events to authenticated;
grant select, insert, update, delete on public.platform_billing_plans,
  public.platform_billing_prices, public.platform_billing_accounts,
  public.platform_subscriptions, public.platform_billing_invoices,
  public.platform_payment_attempts, public.platform_provider_events,
  public.platform_billing_audit_events to service_role;
revoke delete on public.platform_billing_plans, public.platform_billing_prices,
  public.platform_billing_accounts, public.platform_subscriptions,
  public.platform_billing_invoices, public.platform_payment_attempts,
  public.platform_provider_events, public.platform_billing_audit_events
from service_role;
revoke update on public.platform_billing_audit_events from service_role;

create policy platform_billing_plans_public_catalog
on public.platform_billing_plans for select to anon, authenticated
using (is_active);

create policy platform_billing_prices_public_catalog
on public.platform_billing_prices for select to anon, authenticated
using (
  is_active
  and valid_from <= now()
  and (valid_until is null or valid_until > now())
  and exists (
    select 1 from public.platform_billing_plans p
    where p.id = platform_billing_prices.plan_id and p.is_active
  )
);

create policy platform_billing_accounts_select_admins
on public.platform_billing_accounts for select to authenticated
using (public.is_org_admin(organization_id));

create policy platform_subscriptions_select_admins
on public.platform_subscriptions for select to authenticated
using (
  exists (
    select 1 from public.platform_billing_accounts a
    where a.id = platform_subscriptions.billing_account_id
      and public.is_org_admin(a.organization_id)
  )
);

create policy platform_billing_invoices_select_admins
on public.platform_billing_invoices for select to authenticated
using (
  exists (
    select 1 from public.platform_billing_accounts a
    where a.id = platform_billing_invoices.billing_account_id
      and public.is_org_admin(a.organization_id)
  )
);

create policy platform_payment_attempts_select_admins
on public.platform_payment_attempts for select to authenticated
using (
  exists (
    select 1 from public.platform_billing_accounts a
    where a.id = platform_payment_attempts.billing_account_id
      and public.is_org_admin(a.organization_id)
  )
);

create policy platform_billing_audit_events_select_admins
on public.platform_billing_audit_events for select to authenticated
using (public.is_org_admin(organization_id));
