\set ON_ERROR_STOP on

-- Tenant-owned references must belong to the same organization as the new row.
do $test$
declare
  policy_check text;
begin
  select with_check into policy_check
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'organization_marketplace_pact_installs'
    and policyname = 'organization_marketplace_pact_installs_insert';

  if policy_check is null
    or policy_check !~* 'd\.organization_id\s*=\s*organization_marketplace_pact_installs\.organization_id'
    or policy_check !~* 'p\.status\s*=\s*''published''' then
    raise exception 'Marketplace installs must bind a published package and same-organization document';
  end if;
  if policy_check ~* 'd\.organization_id\s*=\s*d\.organization_id' then
    raise exception 'Marketplace install document organization check is tautological';
  end if;

  select with_check into policy_check
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'supplier_item_offers'
    and policyname = 'supplier_item_offers_insert';

  if policy_check is null
    or policy_check !~* 'c\.organization_id\s*=\s*supplier_item_offers\.organization_id'
    or policy_check !~* 'c\.kind\s*=\s*ANY'
    or policy_check !~* 'c\.archived_at\s+IS\s+NULL' then
    raise exception 'Supplier offers must reference an active supplier contact in the same organization';
  end if;

  select with_check into policy_check
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'supplier_profiles'
    and policyname = 'supplier_profiles_create_managers';

  if policy_check is null
    or policy_check !~* 'c\.organization_id\s*=\s*supplier_profiles\.organization_id'
    or policy_check !~* 'c\.kind\s*=\s*ANY'
    or policy_check !~* 'c\.archived_at\s+IS\s+NULL' then
    raise exception 'Supplier profile creation must reference an active same-organization supplier';
  end if;

  select with_check into policy_check
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'supplier_profiles'
    and policyname = 'supplier_profiles_update_managers';

  if policy_check is null
    or policy_check !~* 'c\.organization_id\s*=\s*supplier_profiles\.organization_id'
    or policy_check !~* 'c\.kind\s*=\s*ANY'
    or policy_check !~* 'c\.archived_at\s+IS\s+NULL' then
    raise exception 'Supplier profile updates must reference an active same-organization supplier';
  end if;
end;
$test$;
