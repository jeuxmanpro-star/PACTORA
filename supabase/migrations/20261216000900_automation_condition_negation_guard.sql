-- Fail closed for malformed condition trees, including invalid leaves nested under NOT.
-- Keep the existing evaluator implementation behind a validating public wrapper.
create or replace function public.automation_condition_is_valid(
  condition_node jsonb,
  nesting_depth integer default 0
)
returns boolean
language plpgsql
immutable
security invoker
set search_path = pg_catalog, public
as $valid$
declare
  logical_operator text;
  child_node jsonb;
  field_path text;
  comparison_operator text;
  expected_value jsonb;
  child_count integer;
begin
  if nesting_depth is null or nesting_depth > 5
     or condition_node is null or jsonb_typeof(condition_node) <> 'object' then
    return false;
  end if;
  logical_operator := condition_node ->> 'op';
  -- If an op key is supplied, it must identify a supported logical node.
  -- Never reinterpret an unknown logical operator as a valid leaf condition.
  if condition_node ? 'op' and (logical_operator is null or logical_operator not in ('and','or','not')) then
    return false;
  end if;
  if logical_operator in ('and','or','not') then
    if jsonb_typeof(condition_node -> 'children') <> 'array' then return false; end if;
    child_count := jsonb_array_length(condition_node -> 'children');
    if child_count > 20 or (logical_operator = 'not' and child_count <> 1) then return false; end if;
    for child_node in select value from jsonb_array_elements(condition_node -> 'children')
    loop
      if not public.automation_condition_is_valid(child_node,nesting_depth + 1) then return false; end if;
    end loop;
    return true;
  end if;
  field_path := condition_node ->> 'field';
  comparison_operator := condition_node ->> 'operator';
  expected_value := condition_node -> 'value';
  if field_path is null or char_length(field_path) > 160
     or field_path !~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*){0,3}$'
     or comparison_operator is null
     or comparison_operator not in ('exists','eq','neq','contains','gt','gte','lt','lte','in') then
    return false;
  end if;
  if comparison_operator = 'exists' then return true; end if;
  if expected_value is null then return false; end if;
  if comparison_operator = 'in' then return jsonb_typeof(expected_value) = 'array'; end if;
  if comparison_operator in ('gt','gte','lt','lte') then return jsonb_typeof(expected_value) = 'number'; end if;
  return comparison_operator in ('eq','neq','contains');
end;
$valid$;

revoke all on function public.automation_condition_is_valid(jsonb,integer)
  from public, anon, authenticated;
grant execute on function public.automation_condition_is_valid(jsonb,integer)
  to service_role;

alter function public.automation_condition_matches(jsonb,jsonb,integer)
  rename to automation_condition_matches_unchecked;

create or replace function public.automation_condition_matches(
  event_context jsonb,
  condition_node jsonb,
  nesting_depth integer default 0
)
returns boolean
language plpgsql
immutable
security invoker
set search_path = pg_catalog, public
as $safe$
begin
  if event_context is null or jsonb_typeof(event_context) <> 'object'
     or not public.automation_condition_is_valid(condition_node,nesting_depth) then
    return false;
  end if;
  return public.automation_condition_matches_unchecked(event_context,condition_node,nesting_depth);
end;
$safe$;

revoke all on function public.automation_condition_matches(jsonb,jsonb,integer)
  from public, anon, authenticated;
grant execute on function public.automation_condition_matches(jsonb,jsonb,integer)
  to service_role;
revoke all on function public.automation_condition_matches_unchecked(jsonb,jsonb,integer)
  from public, anon, authenticated;
grant execute on function public.automation_condition_matches_unchecked(jsonb,jsonb,integer)
  to service_role;
