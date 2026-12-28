\set ON_ERROR_STOP on

-- Tenant references must be scoped to the same organization as the new row.
do $test$
declare
  policy_check text;
begin
  select with_check into policy_check
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'organization_marketplace_pact_installs'
    and policyname = 'organization_marketplace_pact_installs_insert';
  if policy_check is null or policy_check !~* 'd\.organization_id\s*=\s*organization_marketplace_pact_installs\.organization_id' then
    raise exception 'Marketplace installs must bind the target document to the install organization';
  end if;
  if policy_check ~* 'd\.organization_id\s*=\s*d\.organization_id' then
    raise exception 'Marketplace install document organization check is tautological';
  end if;

  select with_check into policy_check
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'supplier_item_offers'
    and policyname = 'supplier_item_offers_insert';
  if policy_check is null or policy_check !~* 'c\.organization_id\s*=\s*supplier_item_offers\.organization_id' then
    raise exception 'Supplier offers must bind the supplier contact to the offer organization';
  end if;

  select with_check into policy_check
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'supplier_profiles'
    and policyname in ('supplier_profiles_create_managers', 'supplier_profiles_update_managers')
    and policy_check is null;
  -- Assert both profile write paths explicitly below.
  if not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'supplier_profiles'
      and policyname = 'supplier_profiles_create_managers'
      and with_check ~* 'c\.organization_id\s*=\s*supplier_profiles\.organization_id'
  ) or not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'supplier_profiles'
      and policyname = 'supplier_profiles_update_managers'
      and with_check ~* 'c\.organization_id\s*=\s*supplier_profiles\.organization_id'
  ) then
    raise exception 'Supplier profile writes must bind supplier contacts to the profile organization';
  end if;
end;
$test$;
