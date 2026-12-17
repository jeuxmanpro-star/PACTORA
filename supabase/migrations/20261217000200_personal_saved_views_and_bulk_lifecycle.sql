-- Saved owner-scoped views and atomic bulk lifecycle operations for the personal vault.
create table public.personal_document_saved_views (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 48),
  document_mode text not null check (document_mode in ('active','archived')),
  filters jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(id, owner_user_id),
  constraint personal_document_saved_views_filters_shape check (
    jsonb_typeof(filters) = 'object'
    and pg_column_size(filters) <= 4096
    and filters - array['query','category','expiry','sort'] = '{}'::jsonb
    and (filters->'query' is null or (jsonb_typeof(filters->'query')='string' and char_length(filters->>'query') <= 120))
    and (filters->'category' is null or (jsonb_typeof(filters->'category')='string' and filters->>'category' in ('all','identity','education','employment','finance','health_admin','housing','legal','certificate','other')))
    and (filters->'expiry' is null or (jsonb_typeof(filters->'expiry')='string' and filters->>'expiry' in ('all','expiring','expired','no-date')))
    and (filters->'sort' is null or (jsonb_typeof(filters->'sort')='string' and filters->>'sort' in ('recent','oldest','title')))
  )
);
create unique index personal_document_saved_views_owner_name_idx
  on public.personal_document_saved_views(owner_user_id, document_mode, lower(name));
create index personal_document_saved_views_owner_created_idx
  on public.personal_document_saved_views(owner_user_id, document_mode, created_at desc);

create or replace function public.enforce_personal_saved_view_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_user_id::text || ':' || new.document_mode, 0));
  select count(*) into v_count
  from public.personal_document_saved_views
  where owner_user_id = new.owner_user_id
    and document_mode = new.document_mode
    and (tg_op <> 'UPDATE' or id <> new.id);
  if v_count >= 20 then
    raise exception 'At most 20 saved views are allowed per list' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_personal_saved_view_limit() from public, anon, authenticated, service_role;
create constraint trigger personal_saved_view_limit_guard
after insert or update of owner_user_id, document_mode on public.personal_document_saved_views
deferrable initially deferred
for each row execute function public.enforce_personal_saved_view_limit();

alter table public.personal_document_saved_views enable row level security;
grant select, insert, update, delete on public.personal_document_saved_views to authenticated;
create policy personal_document_saved_views_owner_all on public.personal_document_saved_views
for all to authenticated using (owner_user_id = auth.uid())
with check (owner_user_id = auth.uid());

create or replace function public.bulk_update_personal_document_lifecycle(
  p_document_ids uuid[],
  p_intent text
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid := auth.uid();
  v_expected integer;
  v_locked integer := 0;
  v_document_id uuid;
  v_target_status text;
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_intent is null or p_intent not in ('archive','restore') then
    raise exception 'Unsupported lifecycle operation' using errcode = '22023';
  end if;
  if p_document_ids is null or cardinality(p_document_ids) = 0 or cardinality(p_document_ids) > 100 then
    raise exception 'Select between 1 and 100 documents' using errcode = '22023';
  end if;
  select count(distinct id) into v_expected from unnest(p_document_ids) id;
  if v_expected <> cardinality(p_document_ids) then
    raise exception 'Duplicate document identifiers are not allowed' using errcode = '22023';
  end if;

  for v_document_id in
    select d.id
    from public.personal_documents d
    where d.id = any(p_document_ids)
      and d.owner_user_id = v_owner
      and ((p_intent = 'archive' and d.status = 'active')
        or (p_intent = 'restore' and d.status = 'archived'))
    order by d.id
    for update
  loop
    v_locked := v_locked + 1;
  end loop;

  if v_locked <> v_expected then
    raise exception 'One or more documents are unavailable or in the wrong state; nothing was changed'
      using errcode = '42501';
  end if;

  v_target_status := case when p_intent = 'archive' then 'archived' else 'active' end;
  update public.personal_documents
  set status = v_target_status,
      archived_at = case when p_intent = 'archive' then now() else null end
  where id = any(p_document_ids) and owner_user_id = v_owner;

  return v_locked;
end;
$$;
revoke all on function public.bulk_update_personal_document_lifecycle(uuid[],text) from public, anon;
grant execute on function public.bulk_update_personal_document_lifecycle(uuid[],text) to authenticated;

do $$
begin
  if not has_table_privilege('authenticated','public.personal_document_saved_views','SELECT') then
    raise exception 'Owners must be able to read their saved views';
  end if;
  if not has_function_privilege('authenticated','public.bulk_update_personal_document_lifecycle(uuid[],text)','EXECUTE') then
    raise exception 'Owners must be able to run guarded bulk lifecycle operations';
  end if;
  if has_function_privilege('anon','public.bulk_update_personal_document_lifecycle(uuid[],text)','EXECUTE') then
    raise exception 'Anonymous callers must not run bulk lifecycle operations';
  end if;
end;
$$;
