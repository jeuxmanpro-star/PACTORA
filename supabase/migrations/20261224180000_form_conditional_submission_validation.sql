create or replace function public.organization_form_condition_matches(p_condition jsonb,p_answers jsonb)
returns boolean
language plpgsql immutable
set search_path = pg_catalog, public
as $function$
declare
  v_actual jsonb;
  v_expected text;
  v_operator text;
  v_text text;
begin
  if p_condition is null then return true; end if;
  v_actual := p_answers -> (p_condition->>'fieldId');
  v_operator := p_condition->>'operator';
  v_expected := p_condition->>'value';
  if v_operator = 'answered' then
    return v_actual is not null and v_actual <> 'null'::jsonb
      and v_actual <> '""'::jsonb
      and not (jsonb_typeof(v_actual)='array' and jsonb_array_length(v_actual)=0);
  end if;
  if jsonb_typeof(v_actual)='array' then
    return case v_operator
      when 'contains' then exists(select 1 from jsonb_array_elements_text(v_actual) x where x=v_expected)
      when 'equals' then exists(select 1 from jsonb_array_elements_text(v_actual) x where x=v_expected)
      when 'not_equals' then not exists(select 1 from jsonb_array_elements_text(v_actual) x where x=v_expected)
      else false end;
  end if;
  v_text := case when jsonb_typeof(v_actual)='string' then v_actual #>> '{}' else '' end;
  return case v_operator
    when 'equals' then v_text = coalesce(v_expected,'')
    when 'not_equals' then v_text <> coalesce(v_expected,'')
    when 'contains' then position(lower(coalesce(v_expected,'')) in lower(v_text)) > 0
    else false end;
end;
$function$;

create or replace function public.submit_public_organization_form(p_slug text,p_answers jsonb)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare
  v_form_id uuid;
  v_submission_id uuid;
  v_form_schema jsonb;
  v_field jsonb;
  v_page jsonb;
  v_field_id text;
  v_field_type text;
  v_required boolean;
  v_value jsonb;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 65536 then
    raise exception 'Invalid form answers' using errcode = '22023';
  end if;
  select f.id,f.form_schema into v_form_id,v_form_schema
    from public.organization_forms f where f.public_slug=p_slug and f.status='published' limit 1;
  if v_form_id is null then raise exception 'Form not found' using errcode = 'P0002'; end if;

  for v_field in select item from jsonb_array_elements(v_form_schema->'fields') item
  loop
    v_field_id := v_field->>'id';
    if v_field ? 'visibleWhen' and not public.organization_form_condition_matches(v_field->'visibleWhen',p_answers) then
      continue;
    end if;
    if v_field ? 'pageId' then
      select item into v_page from jsonb_array_elements(coalesce(v_form_schema->'pages','[]'::jsonb)) item
        where item->>'id'=v_field->>'pageId' limit 1;
      if v_page is not null and v_page ? 'visibleWhen'
        and not public.organization_form_condition_matches(v_page->'visibleWhen',p_answers) then
        continue;
      end if;
      v_page := null;
    end if;
    v_field_type := v_field->>'type';
    v_required := coalesce((v_field->>'required')::boolean,false);
    v_value := p_answers->v_field_id;
    if v_value is null or v_value='null'::jsonb or v_value='""'::jsonb
      or (jsonb_typeof(v_value)='array' and jsonb_array_length(v_value)=0) then
      if v_required then raise exception 'Required answer missing' using errcode='22023'; end if;
      continue;
    end if;
    if v_field_type='multiple_choice' then
      if jsonb_typeof(v_value)<>'array' then raise exception 'Invalid multiple choice answer' using errcode='22023'; end if;
      if exists(select 1 from jsonb_array_elements(v_value) answer
        where jsonb_typeof(answer)<>'string'
          or not exists(select 1 from jsonb_array_elements(v_field->'options') option where option=answer)) then
        raise exception 'Invalid multiple choice option' using errcode='22023';
      end if;
    else
      if jsonb_typeof(v_value)<>'string' or char_length(v_value #>> '{}')>10000 then
        raise exception 'Invalid answer value' using errcode='22023';
      end if;
      if v_field_type='single_choice' and not exists(select 1 from jsonb_array_elements(v_field->'options') option where option=v_value) then
        raise exception 'Invalid choice option' using errcode='22023';
      end if;
      if v_field_type='email' and (v_value #>> '{}') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        raise exception 'Invalid email answer' using errcode='22023';
      end if;
      if v_field_type='number' and (v_value #>> '{}') !~ '^-?[0-9]+(\.[0-9]+)?$' then
        raise exception 'Invalid number answer' using errcode='22023';
      end if;
    end if;
  end loop;

  if exists(select 1 from jsonb_object_keys(p_answers) answer_key
    where not exists(select 1 from jsonb_array_elements(v_form_schema->'fields') item where item->>'id'=answer_key)) then
    raise exception 'Unknown answer field' using errcode='22023';
  end if;
  insert into public.organization_form_submissions(form_id,answers)
    values(v_form_id,p_answers) returning id into v_submission_id;
  return v_submission_id;
end;
$function$;

revoke all on function public.organization_form_condition_matches(jsonb,jsonb) from public;
revoke all on function public.submit_public_organization_form(text,jsonb) from public;
grant execute on function public.submit_public_organization_form(text,jsonb) to anon,authenticated;
