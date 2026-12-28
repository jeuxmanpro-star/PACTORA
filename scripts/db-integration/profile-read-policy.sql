\set ON_ERROR_STOP on

-- Exactly one SELECT policy must preserve both self and active-colleague visibility.
do $test$
declare
  select_policy_count integer;
  select_policy text;
begin
  select count(*), min(coalesce(qual, ''))
  into select_policy_count, select_policy
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'profiles'
    and cmd = 'SELECT'
    and roles @> array['authenticated']::name[];

  if select_policy_count <> 1 then
    raise exception 'Expected one authenticated profiles SELECT policy, found %', select_policy_count;
  end if;

  if select_policy !~* 'user_id\s*=\s*\(\s*SELECT\s+auth\.uid\(\)' then
    raise exception 'Profiles SELECT policy must preserve cached self visibility';
  end if;

  if select_policy !~* 'EXISTS' or select_policy !~* 'is_org_member' then
    raise exception 'Profiles SELECT policy must preserve active organization colleague visibility';
  end if;
end;
$test$;
