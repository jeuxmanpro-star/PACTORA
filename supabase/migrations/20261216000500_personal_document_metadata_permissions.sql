-- Restrict authenticated document updates to editable metadata and lifecycle fields.
revoke update on public.personal_documents from authenticated;
grant update (title, category, description, expires_on, status, archived_at)
  on public.personal_documents to authenticated;

do $$
begin
  if has_table_privilege('authenticated','public.personal_documents','UPDATE') then
    raise exception 'Authenticated must not retain table-level UPDATE on personal_documents';
  end if;
  if not has_column_privilege('authenticated','public.personal_documents','title','UPDATE')
    or not has_column_privilege('authenticated','public.personal_documents','category','UPDATE')
    or not has_column_privilege('authenticated','public.personal_documents','description','UPDATE')
    or not has_column_privilege('authenticated','public.personal_documents','expires_on','UPDATE') then
    raise exception 'Authenticated metadata update grants are incomplete';
  end if;
  if has_column_privilege('authenticated','public.personal_documents','owner_user_id','UPDATE')
    or has_column_privilege('authenticated','public.personal_documents','status_before_trash','UPDATE')
    or has_column_privilege('authenticated','public.personal_documents','trashed_at','UPDATE')
    or has_column_privilege('authenticated','public.personal_documents','purge_after','UPDATE')
    or has_column_privilege('authenticated','public.personal_documents','deletion_started_at','UPDATE')
    or has_column_privilege('authenticated','public.personal_documents','deleted_at','UPDATE') then
    raise exception 'Authenticated has an unsafe personal document update grant';
  end if;
end;
$$;