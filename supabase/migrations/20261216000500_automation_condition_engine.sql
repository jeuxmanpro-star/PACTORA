-- Bounded, typed automation conditions shared by planning and execution.
-- User-authored conditions are data only: no SQL fragments or dynamic operators.

-- Validate a subtree before NOT can invert its result. Invalid conditions
-- must never become successful matches merely because NOT flips false.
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
  child_count integer;
  field_path text;
  comparison_operator text;
  expected_value jsonb;
begin
  if nesting_depth is null or nesting_depth > 5
     or condition_node is null or jsonb_typeof(condition_node) <> 'object' then
    return false;
  end if;

  logical_operator := condition_node ->> 'op';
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
     or field_path !~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*){0,3}  event_context jsonb,
  condition_node jsonb,
  nesting_depth integer default 0
)
returns boolean
language plpgsql
immutable
security invoker
set search_path = pg_catalog, public
as $$
declare
  logical_operator text;
  child_node jsonb;
  field_path text;
  comparison_operator text;
  actual_value jsonb;
  expected_value jsonb;
  actual_number numeric;
  expected_number numeric;
  child_result boolean;
  child_count integer;
begin
  if nesting_depth is null or nesting_depth > 5
     or event_context is null or jsonb_typeof(event_context) <> 'object'
     or condition_node is null or jsonb_typeof(condition_node) <> 'object' then
    return false;
  end if;

  logical_operator := condition_node ->> 'op';
  if logical_operator in ('and','or','not') then
    if jsonb_typeof(condition_node -> 'children') <> 'array' then
      return false;
    end if;
    child_count := jsonb_array_length(condition_node -> 'children');
    if child_count > 20 or (logical_operator = 'not' and child_count <> 1) then
      return false;
    end if;

    if logical_operator = 'and' then
      for child_node in select value from jsonb_array_elements(condition_node -> 'children')
      loop
        child_result := public.automation_condition_matches(event_context, child_node, nesting_depth + 1);
        if not child_result then return false; end if;
      end loop;
      return true;
    elsif logical_operator = 'not' then
      select value into child_node
      from jsonb_array_elements(condition_node -> 'children')
      limit 1;
      if not public.automation_condition_is_valid(child_node,nesting_depth + 1) then
        return false;
      end if;
      return not public.automation_condition_matches(event_context, child_node, nesting_depth + 1);
    end if;

    for child_node in select value from jsonb_array_elements(condition_node -> 'children')
    loop
      child_result := public.automation_condition_matches(event_context, child_node, nesting_depth + 1);
      if child_result then return true; end if;
    end loop;
    return false;
  end if;

  field_path := condition_node ->> 'field';
  comparison_operator := condition_node ->> 'operator';
  if field_path is null
     or char_length(field_path) > 160
     or field_path !~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,3}$'
     or comparison_operator not in ('exists','eq','neq','contains','gt','gte','lt','lte','in') then
    return false;
  end if;

  actual_value := event_context #> string_to_array(field_path, '.');
  expected_value := condition_node -> 'value';

  if comparison_operator = 'exists' then
    return actual_value is not null;
  end if;
  -- A missing field never satisfies a negative comparison: fail closed.
  if actual_value is null then
    return false;
  end if;
  if expected_value is null then
    return false;
  end if;

  if comparison_operator = 'eq' then
    return actual_value = expected_value;
  elsif comparison_operator = 'neq' then
    return actual_value is distinct from expected_value;
  elsif comparison_operator = 'in' then
    return jsonb_typeof(expected_value) = 'array'
      and actual_value is not null
      and expected_value @> jsonb_build_array(actual_value);
  elsif comparison_operator = 'contains' then
    if jsonb_typeof(actual_value) in ('array','object') then
      return actual_value @> expected_value;
    elsif jsonb_typeof(actual_value) = 'string'
       and jsonb_typeof(expected_value) = 'string' then
      return position(expected_value #>> '{}' in actual_value #>> '{}') > 0;
    end if;
    return false;
  end if;

  if jsonb_typeof(actual_value) <> 'number'
     or jsonb_typeof(expected_value) <> 'number' then
    return false;
  end if;
  actual_number := (actual_value #>> '{}')::numeric;
  expected_number := (expected_value #>> '{}')::numeric;

  if comparison_operator = 'gt' then return actual_number > expected_number; end if;
  if comparison_operator = 'gte' then return actual_number >= expected_number; end if;
  if comparison_operator = 'lt' then return actual_number < expected_number; end if;
  if comparison_operator = 'lte' then return actual_number <= expected_number; end if;
  return false;
end;
$$;

revoke all on function public.automation_condition_matches(jsonb,jsonb,integer)
  from public, anon, authenticated;
grant execute on function public.automation_condition_matches(jsonb,jsonb,integer)
  to service_role;

-- Preserve the runner's public internal signature while replacing its permissive
-- first-level text comparisons with the shared typed JSON evaluator.
create or replace function public.evaluate_automation_condition(
  condition_node jsonb,
  event_row public.automation_event_outbox,
  depth integer default 0
)
returns boolean
language plpgsql
immutable
security invoker
set search_path = pg_catalog, public
as $$
begin
  return public.automation_condition_matches(
    jsonb_build_object(
      'event_type', event_row.event_type,
      'subject_type', event_row.subject_type,
      'subject_id', event_row.subject_id,
      'payload', event_row.payload
    ),
    condition_node,
    depth
  );
end;
$$;

revoke all on function public.evaluate_automation_condition(jsonb,public.automation_event_outbox,integer)
  from public, anon, authenticated;

-- Filter non-matching rules before creating durable execution/action rows.
create or replace function public.dispatch_automation_outbox(batch_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  event_row public.automation_event_outbox%rowtype;
  rule_row record;
  processed integer := 0;
  planned integer := 0;
  inserted_count integer;
  lease_value uuid;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if batch_limit is null or batch_limit < 1 or batch_limit > 100 then
    raise exception 'Batch limit must be between 1 and 100' using errcode = '22023';
  end if;

  for event_row in
    select e.* from public.automation_event_outbox e
    where e.state in ('pending','retry_wait')
      and e.available_at <= now()
    order by e.available_at,e.created_at
    limit batch_limit
    for update skip locked
  loop
    lease_value := gen_random_uuid();
    update public.automation_event_outbox
    set state = 'processing', attempts = attempts + 1,
        lease_token = lease_value, lease_expires_at = now() + interval '2 minutes'
    where id = event_row.id;

    for rule_row in
      select r.id as rule_id, r.organization_id, v.id as version_id,
             v.actions, v.condition_tree
      from public.automation_rules r
      join public.automation_rule_versions v
        on v.id = r.current_version_id and v.organization_id = r.organization_id
      where r.organization_id = event_row.organization_id
        and r.enabled and v.published_at is not null
        and v.trigger_config ->> 'event_type' = event_row.event_type
        and public.automation_condition_matches(
          jsonb_build_object(
            'event_type', event_row.event_type,
            'subject_type', event_row.subject_type,
            'subject_id', event_row.subject_id,
            'payload', event_row.payload
          ),
          v.condition_tree,
          0
        )
    loop
      insert into public.automation_executions(
        organization_id,rule_id,rule_version_id,event_id,state,correlation_id
      ) values (
        rule_row.organization_id,rule_row.rule_id,rule_row.version_id,
        event_row.id,'queued',event_row.correlation_id
      ) on conflict(event_id,rule_version_id) do nothing;
      get diagnostics inserted_count = row_count;
      if inserted_count > 0 then
        planned := planned + 1;
        insert into public.automation_execution_actions(
          organization_id,execution_id,ordinal,action_type,action_config,idempotency_key
        )
        select rule_row.organization_id, e.id, (a.ordinality - 1)::integer,
          a.item ->> 'type', a.item,
          e.id::text || ':' || (a.ordinality - 1)::text
        from public.automation_executions e
        cross join lateral jsonb_array_elements(rule_row.actions)
          with ordinality as a(item, ordinality)
        where e.event_id = event_row.id and e.rule_version_id = rule_row.version_id
        on conflict (idempotency_key) do nothing;
      end if;
    end loop;

    update public.automation_event_outbox
    set state = 'processed', processed_at = now(),
        lease_token = null, lease_expires_at = null, last_error_code = null
    where id = event_row.id and lease_token = lease_value;
    processed := processed + 1;
  end loop;

  return jsonb_build_object('events_processed',processed,'executions_planned',planned);
end;
$$;

revoke all on function public.dispatch_automation_outbox(integer)
  from public, anon, authenticated;
grant execute on function public.dispatch_automation_outbox(integer) to service_role;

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
as $$
declare
  logical_operator text;
  child_node jsonb;
  field_path text;
  comparison_operator text;
  actual_value jsonb;
  expected_value jsonb;
  actual_number numeric;
  expected_number numeric;
  child_result boolean;
  child_count integer;
begin
  if nesting_depth is null or nesting_depth > 5
     or event_context is null or jsonb_typeof(event_context) <> 'object'
     or condition_node is null or jsonb_typeof(condition_node) <> 'object' then
    return false;
  end if;

  logical_operator := condition_node ->> 'op';
  if logical_operator in ('and','or','not') then
    if jsonb_typeof(condition_node -> 'children') <> 'array' then
      return false;
    end if;
    child_count := jsonb_array_length(condition_node -> 'children');
    if child_count > 20 or (logical_operator = 'not' and child_count <> 1) then
      return false;
    end if;

    if logical_operator = 'and' then
      for child_node in select value from jsonb_array_elements(condition_node -> 'children')
      loop
        child_result := public.automation_condition_matches(event_context, child_node, nesting_depth + 1);
        if not child_result then return false; end if;
      end loop;
      return true;
    elsif logical_operator = 'not' then
      select value into child_node
      from jsonb_array_elements(condition_node -> 'children')
      limit 1;
      return not public.automation_condition_matches(event_context, child_node, nesting_depth + 1);
    end if;

    for child_node in select value from jsonb_array_elements(condition_node -> 'children')
    loop
      child_result := public.automation_condition_matches(event_context, child_node, nesting_depth + 1);
      if child_result then return true; end if;
    end loop;
    return false;
  end if;

  field_path := condition_node ->> 'field';
  comparison_operator := condition_node ->> 'operator';
  if field_path is null
     or char_length(field_path) > 160
     or field_path !~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,3}$'
     or comparison_operator not in ('exists','eq','neq','contains','gt','gte','lt','lte','in') then
    return false;
  end if;

  actual_value := event_context #> string_to_array(field_path, '.');
  expected_value := condition_node -> 'value';

  if comparison_operator = 'exists' then
    return actual_value is not null;
  end if;
  -- A missing field never satisfies a negative comparison: fail closed.
  if actual_value is null then
    return false;
  end if;
  if expected_value is null then
    return false;
  end if;

  if comparison_operator = 'eq' then
    return actual_value = expected_value;
  elsif comparison_operator = 'neq' then
    return actual_value is distinct from expected_value;
  elsif comparison_operator = 'in' then
    return jsonb_typeof(expected_value) = 'array'
      and actual_value is not null
      and expected_value @> jsonb_build_array(actual_value);
  elsif comparison_operator = 'contains' then
    if jsonb_typeof(actual_value) in ('array','object') then
      return actual_value @> expected_value;
    elsif jsonb_typeof(actual_value) = 'string'
       and jsonb_typeof(expected_value) = 'string' then
      return position(expected_value #>> '{}' in actual_value #>> '{}') > 0;
    end if;
    return false;
  end if;

  if jsonb_typeof(actual_value) <> 'number'
     or jsonb_typeof(expected_value) <> 'number' then
    return false;
  end if;
  actual_number := (actual_value #>> '{}')::numeric;
  expected_number := (expected_value #>> '{}')::numeric;

  if comparison_operator = 'gt' then return actual_number > expected_number; end if;
  if comparison_operator = 'gte' then return actual_number >= expected_number; end if;
  if comparison_operator = 'lt' then return actual_number < expected_number; end if;
  if comparison_operator = 'lte' then return actual_number <= expected_number; end if;
  return false;
end;
$$;

revoke all on function public.automation_condition_matches(jsonb,jsonb,integer)
  from public, anon, authenticated;
grant execute on function public.automation_condition_matches(jsonb,jsonb,integer)
  to service_role;

-- Preserve the runner's public internal signature while replacing its permissive
-- first-level text comparisons with the shared typed JSON evaluator.
create or replace function public.evaluate_automation_condition(
  condition_node jsonb,
  event_row public.automation_event_outbox,
  depth integer default 0
)
returns boolean
language plpgsql
immutable
security invoker
set search_path = pg_catalog, public
as $$
begin
  return public.automation_condition_matches(
    jsonb_build_object(
      'event_type', event_row.event_type,
      'subject_type', event_row.subject_type,
      'subject_id', event_row.subject_id,
      'payload', event_row.payload
    ),
    condition_node,
    depth
  );
end;
$$;

revoke all on function public.evaluate_automation_condition(jsonb,public.automation_event_outbox,integer)
  from public, anon, authenticated;

-- Filter non-matching rules before creating durable execution/action rows.
create or replace function public.dispatch_automation_outbox(batch_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  event_row public.automation_event_outbox%rowtype;
  rule_row record;
  processed integer := 0;
  planned integer := 0;
  inserted_count integer;
  lease_value uuid;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if batch_limit is null or batch_limit < 1 or batch_limit > 100 then
    raise exception 'Batch limit must be between 1 and 100' using errcode = '22023';
  end if;

  for event_row in
    select e.* from public.automation_event_outbox e
    where e.state in ('pending','retry_wait')
      and e.available_at <= now()
    order by e.available_at,e.created_at
    limit batch_limit
    for update skip locked
  loop
    lease_value := gen_random_uuid();
    update public.automation_event_outbox
    set state = 'processing', attempts = attempts + 1,
        lease_token = lease_value, lease_expires_at = now() + interval '2 minutes'
    where id = event_row.id;

    for rule_row in
      select r.id as rule_id, r.organization_id, v.id as version_id,
             v.actions, v.condition_tree
      from public.automation_rules r
      join public.automation_rule_versions v
        on v.id = r.current_version_id and v.organization_id = r.organization_id
      where r.organization_id = event_row.organization_id
        and r.enabled and v.published_at is not null
        and v.trigger_config ->> 'event_type' = event_row.event_type
        and public.automation_condition_matches(
          jsonb_build_object(
            'event_type', event_row.event_type,
            'subject_type', event_row.subject_type,
            'subject_id', event_row.subject_id,
            'payload', event_row.payload
          ),
          v.condition_tree,
          0
        )
    loop
      insert into public.automation_executions(
        organization_id,rule_id,rule_version_id,event_id,state,correlation_id
      ) values (
        rule_row.organization_id,rule_row.rule_id,rule_row.version_id,
        event_row.id,'queued',event_row.correlation_id
      ) on conflict(event_id,rule_version_id) do nothing;
      get diagnostics inserted_count = row_count;
      if inserted_count > 0 then
        planned := planned + 1;
        insert into public.automation_execution_actions(
          organization_id,execution_id,ordinal,action_type,action_config,idempotency_key
        )
        select rule_row.organization_id, e.id, (a.ordinality - 1)::integer,
          a.item ->> 'type', a.item,
          e.id::text || ':' || (a.ordinality - 1)::text
        from public.automation_executions e
        cross join lateral jsonb_array_elements(rule_row.actions)
          with ordinality as a(item, ordinality)
        where e.event_id = event_row.id and e.rule_version_id = rule_row.version_id
        on conflict (idempotency_key) do nothing;
      end if;
    end loop;

    update public.automation_event_outbox
    set state = 'processed', processed_at = now(),
        lease_token = null, lease_expires_at = null, last_error_code = null
    where id = event_row.id and lease_token = lease_value;
    processed := processed + 1;
  end loop;

  return jsonb_build_object('events_processed',processed,'executions_planned',planned);
end;
$$;

revoke all on function public.dispatch_automation_outbox(integer)
  from public, anon, authenticated;
grant execute on function public.dispatch_automation_outbox(integer) to service_role;
