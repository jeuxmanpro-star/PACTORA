-- Preserve access to the exact plan and price terms already attached to an organization's subscription.
-- Public catalog policies remain restricted to currently published plans and prices.

create policy platform_billing_prices_select_subscribed_history
on public.platform_billing_prices for select to authenticated
using (
  exists (
    select 1
    from public.platform_subscriptions s
    join public.platform_billing_accounts a on a.id = s.billing_account_id
    where s.price_id = platform_billing_prices.id
      and public.is_org_admin(a.organization_id)
  )
);

create policy platform_billing_plans_select_subscribed_history
on public.platform_billing_plans for select to authenticated
using (
  exists (
    select 1
    from public.platform_billing_prices price
    join public.platform_subscriptions s on s.price_id = price.id
    join public.platform_billing_accounts a on a.id = s.billing_account_id
    where price.plan_id = platform_billing_plans.id
      and public.is_org_admin(a.organization_id)
  )
);
