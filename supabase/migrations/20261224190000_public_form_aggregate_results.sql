-- Public survey results expose aggregate choice counts only; individual answers remain private.
create or replace function public.get_public_organization_form_results(p_slug text)
returns table (form_title text, submission_count bigint, field_id text, field_label text, option_value text, vote_count bigint)
language sql security definer set search_path = pg_catalog, public
as $function$
  with target as (
    select f.id, f.title, f.form_schema from public.organization_forms f
    where f.public_slug = p_slug and f.status = 'published' and f.form_schema->'publicResults' = 'true'::jsonb limit 1
  ),
  totals as (
    select count(s.id)::bigint as submission_count from target t left join public.organization_form_submissions s on s.form_id = t.id
  ),
  fields as (
    select item->>'id' as field_id, item->>'label' as field_label, option_value
    from target t cross join lateral jsonb_array_elements(t.form_schema->'fields') item
    cross join lateral jsonb_array_elements_text(item->'options') option_value
    where item->>'type' in ('single_choice', 'multiple_choice')
  ),
  votes as (
    select answer.key as field_id, choice.option_value, count(*)::bigint as vote_count
    from target t join public.organization_form_submissions s on s.form_id = t.id
    cross join lateral jsonb_each(s.answers) answer
    cross join lateral (
      select jsonb_array_elements_text(answer.value) as option_value where jsonb_typeof(answer.value) = 'array'
      union all
      select answer.value #>> '{}' as option_value where jsonb_typeof(answer.value) = 'string'
    ) choice
    group by answer.key, choice.option_value
  )
  select t.title, totals.submission_count, fields.field_id, fields.field_label, fields.option_value, coalesce(votes.vote_count, 0)::bigint
  from target t cross join totals cross join fields
  left join votes on votes.field_id = fields.field_id and votes.option_value = fields.option_value
  order by fields.field_id, votes.vote_count desc nulls last, fields.option_value;
$function$;
revoke all on function public.get_public_organization_form_results(text) from public;
grant execute on function public.get_public_organization_form_results(text) to anon, authenticated;
