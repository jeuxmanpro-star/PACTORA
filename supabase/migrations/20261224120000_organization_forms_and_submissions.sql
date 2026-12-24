create table if not exists public.organization_forms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '' check (char_length(description) <= 2000),
  form_schema jsonb not null default '{"version":1,"fields":[]}'::jsonb,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  public_slug text unique,
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  constraint organization_forms_schema_object check (jsonb_typeof(form_schema) = 'object'),
  constraint organization_forms_published_slug check (
    (status = 'published' and public_slug is not null)
    or (status <> 'published')
  )
);

create index if not exists organization_forms_org_updated_idx
  on public.organization_forms (organization_id, updated_at desc);
create index if not exists organization_forms_public_slug_idx
  on public.organization_forms (public_slug) where status = 'published';

create table if not exists public.organization_form_submissions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.organization_forms(id) on delete cascade,
  answers jsonb not null,
  submitted_at timestamptz not null default now(),
  constraint organization_form_submission_answers_object check (jsonb_typeof(answers) = 'object'),
  constraint organization_form_submission_size check (pg_column_size(answers) <= 65536)
);

create index if not exists organization_form_submissions_form_date_idx
  on public.organization_form_submissions (form_id, submitted_at desc);

alter table public.organization_forms enable row level security;
alter table public.organization_form_submissions enable row level security;

drop policy if exists organization_forms_member_select on public.organization_forms;
create policy organization_forms_member_select on public.organization_forms
for select to authenticated
using (exists (
  select 1 from public.organization_memberships m
  where m.organization_id = organization_forms.organization_id
    and m.user_id = auth.uid() and m.status = 'active'
));

drop policy if exists organization_forms_member_insert on public.organization_forms;
create policy organization_forms_member_insert on public.organization_forms
for insert to authenticated
with check (
  created_by = auth.uid() and updated_by = auth.uid()
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_forms.organization_id
      and m.user_id = auth.uid() and m.status = 'active' and m.role <> 'viewer'
  )
);

drop policy if exists organization_forms_member_update on public.organization_forms;
create policy organization_forms_member_update on public.organization_forms
for update to authenticated
using (exists (
  select 1 from public.organization_memberships m
  where m.organization_id = organization_forms.organization_id
    and m.user_id = auth.uid() and m.status = 'active' and m.role <> 'viewer'
))
with check (
  updated_by = auth.uid()
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_forms.organization_id
      and m.user_id = auth.uid() and m.status = 'active' and m.role <> 'viewer'
  )
);

drop policy if exists organization_form_submissions_member_select on public.organization_form_submissions;
create policy organization_form_submissions_member_select on public.organization_form_submissions
for select to authenticated
using (exists (
  select 1 from public.organization_forms f
  join public.organization_memberships m on m.organization_id = f.organization_id
  where f.id = organization_form_submissions.form_id
    and m.user_id = auth.uid() and m.status = 'active'
));

grant select, insert, update on public.organization_forms to authenticated;
grant select on public.organization_form_submissions to authenticated;

create or replace function public.get_public_organization_form(p_slug text)
returns table(id uuid, title text, description text, form_schema jsonb)
language sql
security definer
set search_path = pg_catalog, public
as $
  select f.id, f.title, f.description, f.form_schema
  from public.organization_forms f
  where f.public_slug = p_slug and f.status = 'published'
  limit 1;
$;

create or replace function public.submit_public_organization_form(p_slug text, p_answers jsonb)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $
declare
  v_form_id uuid;
  v_submission_id uuid;
  v_field jsonb;
  v_field_id text;
  v_field_type text;
  v_required boolean;
  v_value jsonb;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 65536 then
    raise exception 'Invalid form answers' using errcode = '22023';
  end if;
  select f.id into v_form_id
  from public.organization_forms f
  where f.public_slug = p_slug and f.status = 'published'
  limit 1;
  if v_form_id is null then
    raise exception 'Form not found' using errcode = 'P0002';
  end if;

  -- Validate the public payload again inside the database: the RPC is callable
  -- directly by anonymous clients, so API-only validation is not a security boundary.
  for v_field in
    select item from public.organization_forms f,
      lateral jsonb_array_elements(f.form_schema->'fields') item
    where f.id = v_form_id
  loop
    v_field_id := v_field->>'id';
    v_field_type := v_field->>'type';
    v_required := coalesce((v_field->>'required')::boolean, false);
    v_value := p_answers->v_field_id;

    if v_value is null or v_value = 'null'::jsonb or v_value = '""'::jsonb
       or (jsonb_typeof(v_value) = 'array' and jsonb_array_length(v_value) = 0) then
      if v_required then
        raise exception 'Required answer missing' using errcode = '22023';
      end if;
      continue;
    end if;

    if v_field_type = 'multiple_choice' then
      if jsonb_typeof(v_value) <> 'array' then
        raise exception 'Invalid multiple choice answer' using errcode = '22023';
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_value) answer
        where jsonb_typeof(answer) <> 'string'
          or not exists (
            select 1 from jsonb_array_elements(v_field->'options') option
            where option = answer
          )
      ) then
        raise exception 'Invalid multiple choice option' using errcode = '22023';
      end if;
    else
      if jsonb_typeof(v_value) <> 'string' or char_length(v_value #>> '{}') > 10000 then
        raise exception 'Invalid answer value' using errcode = '22023';
      end if;
      if v_field_type = 'single_choice' and not exists (
        select 1 from jsonb_array_elements(v_field->'options') option
        where option = v_value
      ) then
        raise exception 'Invalid choice option' using errcode = '22023';
      end if;
      if v_field_type = 'email' and (v_value #>> '{}') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+
  return v_submission_id;
end;
$;

revoke all on function public.get_public_organization_form(text) from public;
revoke all on function public.submit_public_organization_form(text, jsonb) from public;
grant execute on function public.get_public_organization_form(text) to anon, authenticated;
grant execute on function public.submit_public_organization_form(text, jsonb) to anon, authenticated;
 then
        raise exception 'Invalid email answer' using errcode = '22023';
      end if;
      if v_field_type = 'number' and (v_value #>> '{}') !~ '^-?[0-9]+(\.[0-9]+)?
  return v_submission_id;
end;
$;

revoke all on function public.get_public_organization_form(text) from public;
revoke all on function public.submit_public_organization_form(text, jsonb) from public;
grant execute on function public.get_public_organization_form(text) to anon, authenticated;
grant execute on function public.submit_public_organization_form(text, jsonb) to anon, authenticated;
 then
        raise exception 'Invalid number answer' using errcode = '22023';
      end if;
    end if;
  end loop;

  if exists (
    select 1 from jsonb_object_keys(p_answers) answer_key
    where not exists (
      select 1 from public.organization_forms f,
        lateral jsonb_array_elements(f.form_schema->'fields') item
      where f.id = v_form_id and item->>'id' = answer_key
    )
  ) then
    raise exception 'Unknown answer field' using errcode = '22023';
  end if;

  insert into public.organization_form_submissions(form_id, answers)
  values (v_form_id, p_answers)
  returning id into v_submission_id;
  return v_submission_id;
end;
$;

revoke all on function public.get_public_organization_form(text) from public;
revoke all on function public.submit_public_organization_form(text, jsonb) from public;
grant execute on function public.get_public_organization_form(text) to anon, authenticated;
grant execute on function public.submit_public_organization_form(text, jsonb) to anon, authenticated;
