-- Atomic bulk lifecycle operations for the private personal vault.
-- The per-document RPCs remain the single source of truth for policy and audit events.
create or replace function public.bulk_personal_document_lifecycle(
  p_owner_user_id uuid,
  p_document_ids uuid[],
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  document_id uuid;
  processed integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required for bulk personal document operations' using errcode = '42501';
  end if;
  if p_owner_user_id is null or p_document_ids is null
    or cardinality(p_document_ids) < 1 or cardinality(p_document_ids) > 100 then
    raise exception 'Select between 1 and 100 personal documents' using errcode = '22023';
  end if;
  if array_position(p_document_ids, null) is not null
    or (select count(distinct selected_id) from unnest(p_document_ids) as selected_id) <> cardinality(p_document_ids) then
    raise exception 'Document selection contains invalid or duplicate identifiers' using errcode = '22023';
  end if;
  if p_action is null or p_action not in ('trash','restore') then
    raise exception 'Unsupported personal document bulk action' using errcode = '22023';
  end if;

  foreach document_id in array p_document_ids loop
    if p_action = 'trash' then
      perform public.trash_personal_document(p_owner_user_id, document_id);
    else
      perform public.restore_personal_document_from_trash(p_owner_user_id, document_id);
    end if;
    processed := processed + 1;
  end loop;

  return jsonb_build_object('action',p_action,'processed',processed);
end;
$$;
revoke all on function public.bulk_personal_document_lifecycle(uuid,uuid[],text) from public,anon,authenticated;
grant execute on function public.bulk_personal_document_lifecycle(uuid,uuid[],text) to service_role;
