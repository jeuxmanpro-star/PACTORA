-- Server-enforced plan entitlements and idempotent usage metering.
-- This migration depends on the platform billing core from the parent PR.

create table public.platform_entitlement_definitions (
  id uuid primary key default gen_random_uuid(),
  entitlement_key text not null unique,
  name text not null,
  description text,
  value_type text not null,
  unit text,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_entitlement_definitions_key check (entitlement_key ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  constraint platform_entitlement_definitions_name check (char_length(btrim(name)) between 2 and 120),
  constraint platform_entitlement_definitions_description check (description is null or char_length(description) <= 2000),
  constraint platform_entitlement_definitions_type check (value_type in ('boolean', 'quantity')),
  constraint platform_entitlement_definitions_unit check (
    (value_type = 'boolean' and unit is null)
    or (value_type = 'quantity' and unit is not null and char_length(btrim(unit)) between 1 and 40)
  )
);

create table public.platform_plan_entitlements (
  plan_id uuid not null references public.platform_billing_plans(id) on delete restrict,
  entitlement_definition_id uuid not null references public.platform_entitlement_definitions(id) on delete restrict,
  is_enabled boolean not null default true,
  quantity_limit bigint,
  is_unlimited boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, entitlement_definition_id),
  constraint platform_plan_entitlements_limit check (
    quantity_limit is null or quantity_limit between 0 and 9007199254740991
  ),
  constraint platform_plan_entitlements_value_shape check (
    (quantity_limit is null and not is_unlimited)
    or (quantity_limit is not null and not is_unlimited)
    or (quantity_limit is null and is_unlimited)
  )
);

create table public.platform_subscription_entitlements (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null,
  billing_account_id uuid not null,
  entitlement_definition_id uuid not null references public.platform_entitlement_definitions(id) on delete restrict,
  entitlement_key text not null,
  value_type text not null,
  unit text,
  is_enabled boolean not null,
  quantity_limit bigint,
  is_unlimited boolean not null default false,
  source_price_id uuid not null references public.platform_billing_prices(id) on delete restrict,
  period_start timestamptz not null,
  period_end timestamptz not null,
  created_at timestamptz not null default now(),
  constraint platform_subscription_entitlements_subscription_fk
    foreign key (subscription_id, billing_account_id)
    references public.platform_subscriptions(id, billing_account_id) on delete restrict,
  constraint platform_subscription_entitlements_type check (value_type in ('boolean', 'quantity')),
  constraint platform_subscription_entitlements_period check (period_end > period_start),
  constraint platform_subscription_entitlements_key check (entitlement_key ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  constraint platform_subscription_entitlements_value_shape check (
    (value_type = 'boolean' and quantity_limit is null and not is_unlimited and unit is null)
    or (
      value_type = 'quantity' and unit is not null
      and (
        (not is_enabled and quantity_limit is null and not is_unlimited)
        or (is_enabled and is_unlimited and quantity_limit is null)
        or (is_enabled and not is_unlimited and quantity_limit between 0 and 9007199254740991)
      )
    )
  ),
  constraint platform_subscription_entitlements_period_unique
    unique (subscription_id, entitlement_definition_id, period_start),
  constraint platform_subscription_entitlements_id_account_unique unique (id, billing_account_id)
);
create index platform_subscription_entitlements_current_idx
  on public.platform_subscription_entitlements (subscription_id, period_start, period_end);

create table public.platform_entitlement_usage_counters (
  subscription_entitlement_id uuid primary key
    references public.platform_subscription_entitlements(id) on delete restrict,
  quantity_used bigint not null default 0,
  updated_at timestamptz not null default now(),
  constraint platform_entitlement_usage_counters_used check (
    quantity_used between 0 and 9007199254740991
  )
);

create table public.platform_entitlement_usage_events (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null,
  subscription_entitlement_id uuid not null,
  entitlement_key text not null,
  quantity_delta bigint not null,
  idempotency_key text not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  constraint platform_entitlement_usage_events_snapshot_fk
    foreign key (subscription_entitlement_id, billing_account_id)
    references public.platform_subscription_entitlements(id, billing_account_id) on delete restrict,
  constraint platform_entitlement_usage_events_key check (entitlement_key ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  constraint platform_entitlement_usage_events_quantity check (
    quantity_delta between 1 and 1000000000
  ),
  constraint platform_entitlement_usage_events_idempotency check (
    char_length(idempotency_key) between 8 and 128
    and idempotency_key ~ '^[A-Za-z0-9._:-]+$'
  ),
  constraint platform_entitlement_usage_events_metadata check (
    jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 8192
  ),
  constraint platform_entitlement_usage_events_idempotency_unique
    unique (billing_account_id, idempotency_key)
);
create index platform_entitlement_usage_events_snapshot_idx
  on public.platform_entitlement_usage_events (subscription_entitlement_id, occurred_at desc);

create or replace function public.guard_platform_entitlement_definition_identity()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.entitlement_key is distinct from old.entitlement_key
     or new.value_type is distinct from old.value_type
     or new.unit is distinct from old.unit then
    raise exception 'Entitlement key, value type and unit are immutable'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_entitlement_definition_identity() from public;
create trigger platform_entitlement_definitions_identity_guard
before update on public.platform_entitlement_definitions
for each row execute function public.guard_platform_entitlement_definition_identity();

create or replace function public.set_platform_entitlement_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.set_platform_entitlement_updated_at() from public;
create trigger platform_entitlement_definitions_updated_at
before update on public.platform_entitlement_definitions
for each row execute function public.set_platform_entitlement_updated_at();
create trigger platform_plan_entitlements_updated_at
before update on public.platform_plan_entitlements
for each row execute function public.set_platform_entitlement_updated_at();

create or replace function public.guard_platform_plan_entitlement_value()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  definition_type text;
begin
  select value_type into definition_type
  from public.platform_entitlement_definitions
  where id = new.entitlement_definition_id and is_active;

  if not found then
    raise exception 'An active entitlement definition is required'
      using errcode = '23514';
  end if;

  if definition_type = 'boolean' then
    if new.quantity_limit is not null or new.is_unlimited then
      raise exception 'Boolean entitlements cannot define a quantity limit'
        using errcode = '23514';
    end if;
  elsif not (
    (not new.is_enabled and new.quantity_limit is null and not new.is_unlimited)
    or (new.is_enabled and new.is_unlimited and new.quantity_limit is null)
    or (new.is_enabled and not new.is_unlimited and new.quantity_limit is not null)
  ) then
    raise exception 'Quantity entitlements require a finite limit or explicit unlimited setting'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_platform_plan_entitlement_value() from public;
create trigger platform_plan_entitlements_value_guard
before insert or update on public.platform_plan_entitlements
for each row execute function public.guard_platform_plan_entitlement_value();

create or replace function public.grant_platform_subscription_entitlements()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  selected_plan_id uuid;
begin
  if new.status not in ('active', 'trialing')
     or new.current_period_start is null
     or new.current_period_end is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.status is not distinct from old.status
     and new.current_period_start is not distinct from old.current_period_start
     and new.current_period_end is not distinct from old.current_period_end then
    return new;
  end if;

  select plan_id into selected_plan_id
  from public.platform_billing_prices
  where id = new.price_id;

  if selected_plan_id is null then
    raise exception 'Subscription price has no plan'
      using errcode = '23503';
  end if;

  insert into public.platform_subscription_entitlements (
    subscription_id, billing_account_id, entitlement_definition_id,
    entitlement_key, value_type, unit, is_enabled, quantity_limit,
    is_unlimited, source_price_id, period_start, period_end
  )
  select
    new.id, new.billing_account_id, d.id, d.entitlement_key,
    d.value_type, d.unit, pe.is_enabled, pe.quantity_limit,
    pe.is_unlimited, new.price_id, new.current_period_start, new.current_period_end
  from public.platform_plan_entitlements pe
  join public.platform_entitlement_definitions d
    on d.id = pe.entitlement_definition_id and d.is_active
  where pe.plan_id = selected_plan_id
  on conflict (subscription_id, entitlement_definition_id, period_start) do nothing;

  return new;
end;
$$;
revoke all on function public.grant_platform_subscription_entitlements() from public;
create trigger platform_subscriptions_entitlements_grant
after insert or update of status, current_period_start, current_period_end
on public.platform_subscriptions
for each row execute function public.grant_platform_subscription_entitlements();

create or replace function public.get_effective_platform_entitlements(
  target_organization_id uuid
)
returns table (
  entitlement_key text,
  value_type text,
  unit text,
  is_enabled boolean,
  quantity_limit bigint,
  is_unlimited boolean,
  quantity_used bigint,
  quantity_remaining bigint,
  period_start timestamptz,
  period_end timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null or not public.is_org_member(target_organization_id) then
    raise exception 'Active organization membership required'
      using errcode = '42501';
  end if;

  return query
  select
    se.entitlement_key,
    se.value_type,
    se.unit,
    se.is_enabled,
    se.quantity_limit,
    se.is_unlimited,
    coalesce(c.quantity_used, 0),
    case
      when se.value_type = 'quantity' and not se.is_unlimited
        then greatest(se.quantity_limit - coalesce(c.quantity_used, 0), 0)
      else null
    end,
    se.period_start,
    se.period_end
  from public.platform_billing_accounts a
  join public.platform_subscriptions s
    on s.billing_account_id = a.id
  join public.platform_subscription_entitlements se
    on se.subscription_id = s.id
    and se.billing_account_id = a.id
    and se.period_start = s.current_period_start
    and se.period_end = s.current_period_end
  join public.platform_entitlement_definitions d
    on d.id = se.entitlement_definition_id and d.is_active
  left join public.platform_entitlement_usage_counters c
    on c.subscription_entitlement_id = se.id
  where a.organization_id = target_organization_id
    and s.status in ('active', 'trialing')
    and s.current_period_start <= now()
    and s.current_period_end > now()
  order by se.entitlement_key;
end;
$$;
revoke all on function public.get_effective_platform_entitlements(uuid) from public, anon;
grant execute on function public.get_effective_platform_entitlements(uuid) to authenticated;

create or replace function public.consume_platform_entitlement(
  target_organization_id uuid,
  target_actor_user_id uuid,
  target_entitlement_key text,
  target_quantity bigint,
  target_idempotency_key text,
  target_metadata jsonb default '{}'::jsonb
)
returns table (
  usage_event_id uuid,
  quantity_used bigint,
  quantity_limit bigint,
  is_unlimited boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  billing_account uuid;
  selected_entitlement uuid;
  selected_enabled boolean;
  selected_type text;
  selected_limit bigint;
  selected_unlimited boolean;
  existing_event uuid;
  existing_entitlement_key text;
  existing_quantity bigint;
  used_quantity bigint;
begin
  if target_actor_user_id is null then
    raise exception 'An active organization operator is required'
      using errcode = '42501';
  end if;

  perform 1
  from public.organization_memberships m
  where m.organization_id = target_organization_id
    and m.user_id = target_actor_user_id
    and m.status = 'active'
    and m.role in ('owner', 'admin', 'manager', 'member')
  for share;

  if not found then
    raise exception 'An active organization operator is required'
      using errcode = '42501';
  end if;

  if target_quantity is null or target_quantity not between 1 and 1000000000
     or target_entitlement_key is null
     or target_entitlement_key !~ '^[a-z][a-z0-9_.-]{1,79}$'
     or target_idempotency_key is null
     or char_length(target_idempotency_key) not between 8 and 128
     or target_idempotency_key !~ '^[A-Za-z0-9._:-]+$'
     or target_metadata is null
     or jsonb_typeof(target_metadata) <> 'object'
     or pg_column_size(target_metadata) > 8192 then
    raise exception 'Invalid entitlement usage request'
      using errcode = '22023';
  end if;

  select a.id into billing_account
  from public.platform_billing_accounts a
  where a.organization_id = target_organization_id;

  if billing_account is null then
    raise exception 'Platform billing account not found'
      using errcode = '23503';
  end if;

  select e.id, e.entitlement_key, e.quantity_delta
    into existing_event, existing_entitlement_key, existing_quantity
  from public.platform_entitlement_usage_events e
  where e.billing_account_id = billing_account
    and e.idempotency_key = target_idempotency_key;

  if found then
    if existing_entitlement_key <> target_entitlement_key
       or existing_quantity <> target_quantity then
      raise exception 'Idempotency key was already used for a different entitlement request'
        using errcode = '23514';
    end if;
    select c.quantity_used, se.quantity_limit, se.is_unlimited
      into used_quantity, selected_limit, selected_unlimited
    from public.platform_entitlement_usage_events e
    join public.platform_subscription_entitlements se
      on se.id = e.subscription_entitlement_id
    left join public.platform_entitlement_usage_counters c
      on c.subscription_entitlement_id = se.id
    where e.id = existing_event;
    return query select existing_event, coalesce(used_quantity, 0), selected_limit, selected_unlimited;
    return;
  end if;

  select se.id, se.is_enabled, se.value_type, se.quantity_limit, se.is_unlimited
    into selected_entitlement, selected_enabled, selected_type, selected_limit, selected_unlimited
  from public.platform_subscriptions s
  join public.platform_billing_accounts a on a.id = s.billing_account_id
  join public.platform_subscription_entitlements se
    on se.subscription_id = s.id
    and se.billing_account_id = a.id
    and se.period_start = s.current_period_start
    and se.period_end = s.current_period_end
  join public.platform_entitlement_definitions d
    on d.id = se.entitlement_definition_id and d.is_active
  where a.organization_id = target_organization_id
    and s.status in ('active', 'trialing')
    and s.current_period_start <= now()
    and s.current_period_end > now()
    and se.entitlement_key = target_entitlement_key
  for update of s;

  if not found or not selected_enabled or selected_type <> 'quantity' then
    raise exception 'Requested quantity entitlement is not active for this organization'
      using errcode = '42501';
  end if;

  -- Serialize requests on the subscription, then recheck idempotency for concurrent retries.
  select e.id, e.entitlement_key, e.quantity_delta
    into existing_event, existing_entitlement_key, existing_quantity
  from public.platform_entitlement_usage_events e
  where e.billing_account_id = billing_account
    and e.idempotency_key = target_idempotency_key;

  if found then
    if existing_entitlement_key <> target_entitlement_key
       or existing_quantity <> target_quantity then
      raise exception 'Idempotency key was already used for a different entitlement request'
        using errcode = '23514';
    end if;
    select c.quantity_used, se.quantity_limit, se.is_unlimited
      into used_quantity, selected_limit, selected_unlimited
    from public.platform_entitlement_usage_events e
    join public.platform_subscription_entitlements se
      on se.id = e.subscription_entitlement_id
    left join public.platform_entitlement_usage_counters c
      on c.subscription_entitlement_id = se.id
    where e.id = existing_event;
    return query select existing_event, coalesce(used_quantity, 0), selected_limit, selected_unlimited;
    return;
  end if;

  if not selected_unlimited and (selected_limit is null or target_quantity > selected_limit) then
    raise exception 'Platform entitlement quota exceeded'
      using errcode = '23514';
  end if;

  insert into public.platform_entitlement_usage_counters as current_counter (
    subscription_entitlement_id, quantity_used
  ) values (
    selected_entitlement, target_quantity
  )
  on conflict (subscription_entitlement_id) do update
    set quantity_used = current_counter.quantity_used + excluded.quantity_used,
        updated_at = now()
    where selected_unlimited
       or current_counter.quantity_used + excluded.quantity_used <= selected_limit
  returning current_counter.quantity_used into used_quantity;

  if not found then
    raise exception 'Platform entitlement quota exceeded'
      using errcode = '23514';
  end if;

  insert into public.platform_entitlement_usage_events (
    billing_account_id, subscription_entitlement_id, entitlement_key,
    quantity_delta, idempotency_key, actor_user_id, metadata
  ) values (
    billing_account, selected_entitlement, target_entitlement_key,
    target_quantity, target_idempotency_key, target_actor_user_id, target_metadata
  ) returning id into existing_event;

  return query select existing_event, used_quantity, selected_limit, selected_unlimited;
end;
$$;
revoke all on function public.consume_platform_entitlement(uuid, uuid, text, bigint, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.consume_platform_entitlement(uuid, uuid, text, bigint, text, jsonb)
  to service_role;

alter table public.platform_entitlement_definitions enable row level security;
alter table public.platform_plan_entitlements enable row level security;
alter table public.platform_subscription_entitlements enable row level security;
alter table public.platform_entitlement_usage_counters enable row level security;
alter table public.platform_entitlement_usage_events enable row level security;

revoke all on public.platform_entitlement_definitions, public.platform_plan_entitlements,
  public.platform_subscription_entitlements, public.platform_entitlement_usage_counters,
  public.platform_entitlement_usage_events from anon, authenticated;

grant select on public.platform_entitlement_definitions, public.platform_plan_entitlements to anon, authenticated;
grant select, insert, update on public.platform_entitlement_definitions,
  public.platform_plan_entitlements to service_role;
grant select, insert on public.platform_subscription_entitlements to service_role;
grant select, insert, update on public.platform_entitlement_usage_counters to service_role;
grant select, insert on public.platform_entitlement_usage_events to service_role;

revoke delete on public.platform_entitlement_definitions, public.platform_plan_entitlements,
  public.platform_subscription_entitlements, public.platform_entitlement_usage_counters,
  public.platform_entitlement_usage_events from service_role;
revoke update, delete on public.platform_subscription_entitlements,
  public.platform_entitlement_usage_events from service_role;

create policy platform_entitlement_definitions_public_catalog
on public.platform_entitlement_definitions for select to anon, authenticated
using (is_active);

create policy platform_plan_entitlements_public_catalog
on public.platform_plan_entitlements for select to anon, authenticated
using (
  exists (
    select 1 from public.platform_billing_plans p
    join public.platform_entitlement_definitions d
      on d.id = platform_plan_entitlements.entitlement_definition_id
    where p.id = platform_plan_entitlements.plan_id
      and p.is_active and d.is_active
  )
);
