-- Distinguish restored revisions from ordinary uploads in the immutable audit ledger.
create or replace function public.audit_document_version_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id,
    auth.uid(),
    case
      when new.restored_from_version_id is null then 'document.version_uploaded'
      else 'document.version_restored'
    end,
    'document',
    new.document_id,
    jsonb_strip_nulls(jsonb_build_object(
      'version_id', new.id,
      'version_number', new.version_number,
      'mime_type', new.mime_type,
      'byte_size', new.byte_size,
      'restored_from_version_id', new.restored_from_version_id
    ))
  );
  return new;
end;
$$;
