-- Enforce plan member limits at the database boundary, including concurrent invitation acceptance.
create or replace function public.enforce_subscription_member_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  effective_plan_key text;
  member_limit integer := 2;
  active_member_count integer := 0;
begin
  if new.status <> 'active' then
    return new;
  end if;

  -- Serialize membership activations per organization to prevent two concurrent accepts
  -- from both observing a free slot.
  select case
    when s.status = 'trialing' and s.trial_ends_at > now() then s.plan_key
    when s.status = 'active' then s.plan_key
    when s.status = 'past_due' and s.grace_period_ends_at > now() then s.plan_key
    else 'free'
  end
  into effective_plan_key
  from public.organization_subscriptions s
  where s.organization_id = new.organization_id
  for update;

  if effective_plan_key is null then
    effective_plan_key := 'free';
  end if;

  select coalesce((p.entitlements ->> 'max_members')::integer, 2)
  into member_limit
  from public.subscription_plans p
  where p.plan_key = effective_plan_key;

  if member_limit is null then
    member_limit := 2;
  end if;
  if member_limit = -1 then
    return new;
  end if;

  select count(*)::integer
  into active_member_count
  from public.organization_memberships m
  where m.organization_id = new.organization_id
    and m.status = 'active'
    and m.user_id <> new.user_id;

  if active_member_count >= member_limit then
    raise exception 'The current PACTORA plan has reached its active member limit'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_subscription_member_limit() from public, anon, authenticated;

create trigger organization_membership_plan_limit_insert
before insert on public.organization_memberships
for each row execute function public.enforce_subscription_member_limit();

create trigger organization_membership_plan_limit_reactivation
before update of status on public.organization_memberships
for each row
when (new.status = 'active' and old.status <> 'active')
execute function public.enforce_subscription_member_limit();
