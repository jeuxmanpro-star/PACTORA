-- Preserve access to the exact plan and price terms already attached to an organization's subscription.
-- SECURITY DEFINER helpers deliberately bypass the ledger tables' own RLS while
-- checking the caller's active owner/admin membership, preventing policy recursion.

create or replace function public.can_read_platform_billing_price_history(target_price_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.platform_subscriptions s
    join public.platform_billing_accounts a on a.id = s.billing_account_id
    join public.organization_memberships m on m.organization_id = a.organization_id
    where s.price_id = target_price_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  );
$$;
revoke all on function public.can_read_platform_billing_price_history(uuid) from public, anon;
grant execute on function public.can_read_platform_billing_price_history(uuid) to authenticated;

create or replace function public.can_read_platform_billing_plan_history(target_plan_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.platform_billing_prices price
    join public.platform_subscriptions s on s.price_id = price.id
    join public.platform_billing_accounts a on a.id = s.billing_account_id
    join public.organization_memberships m on m.organization_id = a.organization_id
    where price.plan_id = target_plan_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  );
$$;
revoke all on function public.can_read_platform_billing_plan_history(uuid) from public, anon;
grant execute on function public.can_read_platform_billing_plan_history(uuid) to authenticated;

create policy platform_billing_prices_select_subscribed_history
on public.platform_billing_prices for select to authenticated
using (public.can_read_platform_billing_price_history(id));

create policy platform_billing_plans_select_subscribed_history
on public.platform_billing_plans for select to authenticated
using (public.can_read_platform_billing_plan_history(id));
