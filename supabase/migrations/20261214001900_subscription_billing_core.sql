-- PACTORA subscription core: platform billing is isolated from tenant commercial ledgers.
-- No payment provider is connected by this migration. Provider callbacks must use server-only credentials.

create table public.subscription_plans (
  plan_key text primary key check (plan_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  display_name text not null check (char_length(display_name) between 2 and 80),
  description text not null default '' check (char_length(description) <= 240),
  sort_order integer not null unique check (sort_order >= 0),
  is_public boolean not null default true,
  trial_enabled boolean not null default false,
  entitlements jsonb not null default '{}'::jsonb check (jsonb_typeof(entitlements) = 'object'),
  created_at timestamptz not null default now()
);

insert into public.subscription_plans (plan_key, display_name, description, sort_order, trial_enabled, entitlements) values
('free', 'Essentiel', 'Les fonctions fondamentales pour démarrer.', 0, false,
 '{"max_members":2,"max_documents_month":50,"link_previews":false,"advanced_contracts":false,"custom_branding":false}'::jsonb),
('team', 'Équipe', 'Un espace de travail collaboratif et structuré.', 10, true,
 '{"max_members":10,"max_documents_month":1000,"link_previews":true,"advanced_contracts":true,"custom_branding":false}'::jsonb),
('business', 'Business', 'Des capacités avancées pour les organisations en croissance.', 20, true,
 '{"max_members":50,"max_documents_month":10000,"link_previews":true,"advanced_contracts":true,"custom_branding":true}'::jsonb),
('enterprise', 'Entreprise', 'Un cadre évolutif pour les déploiements institutionnels.', 30, true,
 '{"max_members":-1,"max_documents_month":-1,"link_previews":true,"advanced_contracts":true,"custom_branding":true}'::jsonb);

create table public.subscription_plan_prices (
  id uuid primary key default gen_random_uuid(),
  plan_key text not null references public.subscription_plans(plan_key) on delete restrict,
  billing_interval text not null check (billing_interval in ('monthly', 'yearly')),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  amount_minor bigint not null check (amount_minor >= 0),
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  created_at timestamptz not null default now(),
  constraint subscription_plan_prices_validity check (valid_until is null or valid_until > valid_from)
);
create unique index subscription_plan_prices_one_current
  on public.subscription_plan_prices(plan_key, billing_interval, currency_code)
  where valid_until is null;

create table public.organization_subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  plan_key text not null references public.subscription_plans(plan_key) on delete restrict,
  status text not null check (status in ('active', 'trialing', 'past_due', 'paused', 'canceled')),
  billing_interval text check (billing_interval is null or billing_interval in ('monthly', 'yearly')),
  currency_code text check (currency_code is null or currency_code ~ '^[A-Z]{3}$'),
  current_period_start timestamptz,
  current_period_end timestamptz,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  grace_period_ends_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_subscriptions_period check (
    current_period_end is null or current_period_start is null or current_period_end > current_period_start
  ),
  constraint organization_subscriptions_trial check (
    (status = 'trialing' and trial_started_at is not null and trial_ends_at is not null and trial_ends_at > trial_started_at)
    or (status <> 'trialing')
  ),
  constraint organization_subscriptions_canceled check (
    (status = 'canceled' and canceled_at is not null) or (status <> 'canceled')
  )
);
create index organization_subscriptions_status_idx
  on public.organization_subscriptions(status, trial_ends_at);
create trigger organization_subscriptions_set_updated_at
before update on public.organization_subscriptions
for each row execute function public.set_updated_at();

create table public.organization_subscription_trials (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  subscription_id uuid not null references public.organization_subscriptions(id) on delete cascade,
  plan_key text not null references public.subscription_plans(plan_key) on delete restrict,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  started_by uuid references auth.users(id) on delete set null,
  constraint organization_subscription_trials_dates check (ends_at > started_at)
);

create table public.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  subscription_id uuid not null references public.organization_subscriptions(id) on delete restrict,
  invoice_number text not null unique,
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint generated always as (subtotal_minor + tax_minor) stored,
  status text not null default 'draft' check (status in ('draft', 'issued', 'paid', 'void', 'overdue')),
  description text not null check (char_length(description) between 1 and 500),
  period_start timestamptz,
  period_end timestamptz,
  issued_at timestamptz,
  due_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  constraint subscription_invoices_period check (period_end is null or period_start is null or period_end > period_start),
  constraint subscription_invoices_paid check ((status = 'paid' and paid_at is not null) or status <> 'paid')
);
create index subscription_invoices_org_recent
  on public.subscription_invoices(organization_id, created_at desc);

create table public.subscription_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.subscription_invoices(id) on delete restrict,
  provider text not null check (provider in ('cinetpay', 'paydunya', 'stripe', 'flutterwave', 'manual')),
  provider_reference text,
  payment_method text,
  amount_minor bigint not null check (amount_minor > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending', 'succeeded', 'failed', 'refunded')),
  failure_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_payment_attempts_failure check (failure_code is null or char_length(failure_code) <= 120)
);
create unique index subscription_payment_attempts_provider_reference
  on public.subscription_payment_attempts(provider, provider_reference)
  where provider_reference is not null;
create index subscription_payment_attempts_invoice_recent
  on public.subscription_payment_attempts(invoice_id, created_at desc);
create trigger subscription_payment_attempts_set_updated_at
before update on public.subscription_payment_attempts
for each row execute function public.set_updated_at();

create table public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  subscription_id uuid not null references public.organization_subscriptions(id) on delete restrict,
  actor_user_id uuid,
  event_type text not null check (char_length(event_type) between 1 and 100),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index subscription_events_org_recent
  on public.subscription_events(organization_id, created_at desc);

alter table public.subscription_plans enable row level security;
alter table public.subscription_plan_prices enable row level security;
alter table public.organization_subscriptions enable row level security;
alter table public.organization_subscription_trials enable row level security;
alter table public.subscription_invoices enable row level security;
alter table public.subscription_payment_attempts enable row level security;
alter table public.subscription_events enable row level security;

grant select on public.subscription_plans, public.subscription_plan_prices to authenticated;
grant select on public.organization_subscriptions to authenticated;
grant select on public.subscription_invoices, public.subscription_payment_attempts, public.subscription_events to authenticated;

create policy "subscription_plans_public_read"
on public.subscription_plans for select to authenticated using (is_public);
create policy "subscription_plan_prices_public_read"
on public.subscription_plan_prices for select to authenticated using (
  exists (select 1 from public.subscription_plans p where p.plan_key = subscription_plan_prices.plan_key and p.is_public)
);
create policy "organization_subscriptions_member_read"
on public.organization_subscriptions for select to authenticated using (public.is_org_member(organization_id));
create policy "subscription_invoices_admin_read"
on public.subscription_invoices for select to authenticated using (public.is_org_admin(organization_id));
create policy "subscription_events_admin_read"
on public.subscription_events for select to authenticated using (public.is_org_admin(organization_id));
create policy "subscription_payment_attempts_admin_read"
on public.subscription_payment_attempts for select to authenticated using (
  exists (
    select 1 from public.subscription_invoices i
    where i.id = subscription_payment_attempts.invoice_id
      and public.is_org_admin(i.organization_id)
  )
);

revoke all on public.subscription_plans, public.subscription_plan_prices,
  public.organization_subscriptions, public.organization_subscription_trials,
  public.subscription_invoices, public.subscription_payment_attempts, public.subscription_events
  from anon;
revoke insert, update, delete on public.subscription_plans, public.subscription_plan_prices,
  public.organization_subscriptions, public.organization_subscription_trials,
  public.subscription_invoices, public.subscription_payment_attempts, public.subscription_events
  from anon, authenticated;
grant all on public.subscription_plans, public.subscription_plan_prices,
  public.organization_subscriptions, public.organization_subscription_trials,
  public.subscription_invoices, public.subscription_payment_attempts, public.subscription_events
  to service_role;

create or replace function public.initialize_organization_subscription()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  new_subscription_id uuid;
begin
  insert into public.organization_subscriptions (organization_id, plan_key, status, created_by)
  values (new.id, 'free', 'active', new.created_by)
  returning id into new_subscription_id;

  insert into public.subscription_events (organization_id, subscription_id, actor_user_id, event_type, metadata)
  values (new.id, new_subscription_id, new.created_by, 'subscription.initialized', '{"plan_key":"free"}'::jsonb);
  return new;
end;
$$;

create trigger organizations_initialize_subscription
after insert on public.organizations
for each row execute function public.initialize_organization_subscription();

insert into public.organization_subscriptions (organization_id, plan_key, status, created_by)
select o.id, 'free', 'active', o.created_by
from public.organizations o
on conflict (organization_id) do nothing;

insert into public.subscription_events (organization_id, subscription_id, actor_user_id, event_type, metadata)
select s.organization_id, s.id, s.created_by, 'subscription.initialized', '{"plan_key":"free","source":"backfill"}'::jsonb
from public.organization_subscriptions s
where not exists (
  select 1 from public.subscription_events e
  where e.subscription_id = s.id and e.event_type = 'subscription.initialized'
);

create or replace function public.start_organization_trial(
  target_organization_id uuid,
  target_plan_key text,
  target_trial_days integer default 14
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  current_subscription public.organization_subscriptions%rowtype;
  selected_plan public.subscription_plans%rowtype;
  trial_start timestamptz := now();
  trial_end timestamptz;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.is_org_admin(target_organization_id) then
    raise exception 'Organization administrator required' using errcode = '42501';
  end if;
  if target_trial_days is null or target_trial_days not between 1 and 30 then
    raise exception 'Trial duration must be between 1 and 30 days' using errcode = '22023';
  end if;

  select * into selected_plan
  from public.subscription_plans p
  where p.plan_key = target_plan_key and p.is_public and p.trial_enabled;
  if not found then
    raise exception 'This plan is not available for a trial' using errcode = '22023';
  end if;

  select * into current_subscription
  from public.organization_subscriptions s
  where s.organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Organization subscription not found' using errcode = 'P0002';
  end if;
  if current_subscription.plan_key <> 'free' or current_subscription.status <> 'active' then
    raise exception 'An organization can only start a trial from its free subscription' using errcode = '23514';
  end if;
  if exists (select 1 from public.organization_subscription_trials t where t.organization_id = target_organization_id) then
    raise exception 'This organization has already used its trial' using errcode = '23505';
  end if;

  trial_end := trial_start + make_interval(days => target_trial_days);
  update public.organization_subscriptions
  set plan_key = target_plan_key,
      status = 'trialing',
      trial_started_at = trial_start,
      trial_ends_at = trial_end,
      current_period_start = trial_start,
      current_period_end = trial_end,
      billing_interval = null,
      currency_code = null,
      cancel_at_period_end = false,
      canceled_at = null,
      grace_period_ends_at = null
  where id = current_subscription.id;

  insert into public.organization_subscription_trials (
    organization_id, subscription_id, plan_key, started_at, ends_at, started_by
  ) values (
    target_organization_id, current_subscription.id, target_plan_key, trial_start, trial_end, actor_id
  );

  insert into public.subscription_events (
    organization_id, subscription_id, actor_user_id, event_type, metadata
  ) values (
    target_organization_id, current_subscription.id, actor_id, 'subscription.trial_started',
    jsonb_build_object('plan_key', target_plan_key, 'trial_days', target_trial_days, 'ends_at', trial_end)
  );

  return current_subscription.id;
end;
$$;

create or replace function public.get_organization_entitlements(target_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  effective_plan_key text;
  effective_entitlements jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.is_org_member(target_organization_id) then
    raise exception 'Organization membership required' using errcode = '42501';
  end if;

  select case
    when s.status = 'trialing' and s.trial_ends_at > now() then s.plan_key
    when s.status = 'active' then s.plan_key
    when s.status = 'past_due' and s.grace_period_ends_at > now() then s.plan_key
    else 'free'
  end
  into effective_plan_key
  from public.organization_subscriptions s
  where s.organization_id = target_organization_id;

  if effective_plan_key is null then
    effective_plan_key := 'free';
  end if;

  select p.entitlements into effective_entitlements
  from public.subscription_plans p
  where p.plan_key = effective_plan_key;

  return coalesce(effective_entitlements, '{}'::jsonb);
end;
$$;

create or replace function public.organization_has_entitlement(
  target_organization_id uuid,
  target_entitlement text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(public.get_organization_entitlements(target_organization_id) ->> target_entitlement, 'false') = 'true';
$$;

revoke all on function public.initialize_organization_subscription() from public, anon, authenticated;
revoke all on function public.start_organization_trial(uuid, text, integer) from public, anon;
revoke all on function public.get_organization_entitlements(uuid) from public, anon;
revoke all on function public.organization_has_entitlement(uuid, text) from public, anon;
grant execute on function public.start_organization_trial(uuid, text, integer) to authenticated;
grant execute on function public.get_organization_entitlements(uuid) to authenticated;
grant execute on function public.organization_has_entitlement(uuid, text) to authenticated;

create or replace function public.prevent_subscription_record_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Subscription records are immutable' using errcode = '55000';
end;
$$;

create trigger subscription_events_immutable
before update or delete on public.subscription_events
for each row execute function public.prevent_subscription_record_mutation();

create trigger subscription_trials_immutable
before update or delete on public.organization_subscription_trials
for each row execute function public.prevent_subscription_record_mutation();

create trigger subscription_invoices_immutable_after_issue
before update or delete on public.subscription_invoices
for each row
when (old.status <> 'draft' and current_user <> 'service_role')
execute function public.prevent_subscription_record_mutation();

create trigger subscription_payment_attempts_immutable_after_result
before update or delete on public.subscription_payment_attempts
for each row
when (old.status <> 'pending' and not (old.status = 'succeeded' and new.status = 'refunded'))
execute function public.prevent_subscription_record_mutation();
