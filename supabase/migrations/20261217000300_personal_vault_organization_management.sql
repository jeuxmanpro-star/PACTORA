-- Safe folder/tag maintenance and atomic bulk organization for the personal vault.
create or replace function public.bulk_organize_personal_documents(
  p_document_ids uuid[],
  p_folder_id uuid,
  p_tag_ids uuid[],
  p_replace_tags boolean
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
  v_tag_count integer;
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_document_ids is null or cardinality(p_document_ids) = 0 or cardinality(p_document_ids) > 100 then
    raise exception 'Select between 1 and 100 documents' using errcode = '22023';
  end if;
  if p_replace_tags is null then
    raise exception 'Tag replacement intent is required' using errcode = '22023';
  end if;
  if p_tag_ids is null or cardinality(p_tag_ids) > 20 then
    raise exception 'At most 20 tags may be assigned' using errcode = '22023';
  end if;
  select count(distinct id) into v_expected from unnest(p_document_ids) id;
  if v_expected <> cardinality(p_document_ids) then
    raise exception 'Duplicate document identifiers are not allowed' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_tag_ids) id group by id having count(*) > 1) then
    raise exception 'Duplicate tag identifiers are not allowed' using errcode = '22023';
  end if;
  if p_folder_id is not null and not exists (
    select 1 from public.personal_document_folders f
    where f.id = p_folder_id and f.owner_user_id = v_owner
  ) then
    raise exception 'Personal folder unavailable' using errcode = '42501';
  end if;
  select count(*) into v_tag_count from public.personal_document_tags t
  where t.owner_user_id = v_owner and t.id = any(p_tag_ids);
  if v_tag_count <> cardinality(p_tag_ids) then
    raise exception 'One or more personal tags are unavailable' using errcode = '42501';
  end if;

  for v_document_id in
    select d.id
    from public.personal_documents d
    where d.id = any(p_document_ids)
      and d.owner_user_id = v_owner
      and d.status in ('active','archived')
    order by d.id
    for update
  loop
    v_locked := v_locked + 1;
  end loop;
  if v_locked <> v_expected then
    raise exception 'One or more documents are unavailable; nothing was changed'
      using errcode = '42501';
  end if;

  update public.personal_documents
  set folder_id = p_folder_id
  where id = any(p_document_ids) and owner_user_id = v_owner;

  if p_replace_tags then
    delete from public.personal_document_tag_assignments
    where document_id = any(p_document_ids) and owner_user_id = v_owner;

    insert into public.personal_document_tag_assignments(owner_user_id,document_id,tag_id)
    select v_owner, selected.id, tags.id
    from unnest(p_document_ids) selected(id)
    cross join unnest(p_tag_ids) tags(id);
  end if;

  return v_locked;
end;
$$;
revoke all on function public.bulk_organize_personal_documents(uuid[],uuid,uuid[],boolean) from public, anon;
grant execute on function public.bulk_organize_personal_documents(uuid[],uuid,uuid[],boolean) to authenticated;

do $$
begin
  if not has_function_privilege('authenticated','public.bulk_organize_personal_documents(uuid[],uuid,uuid[],boolean)','EXECUTE') then
    raise exception 'Authenticated owners must be able to organize document batches';
  end if;
  if has_function_privilege('anon','public.bulk_organize_personal_documents(uuid[],uuid,uuid[],boolean)','EXECUTE') then
    raise exception 'Anonymous callers must not organize personal document batches';
  end if;
end;
$$;
