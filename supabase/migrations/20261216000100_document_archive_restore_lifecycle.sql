-- Make the private document archive reversible without mutating or deleting versions.
-- Archiving disables Storage reads through the existing active-document policy.
-- Restoring only reactivates the document record; its original immutable versions remain intact.

create or replace function public.guard_document_archive_transition()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if old.status = new.status then
    if old.archived_at is distinct from new.archived_at then
      raise exception 'Document archive timestamp can only change with its lifecycle status' using errcode = '23514';
    end if;
    return new;
  end if;

  if old.status = 'active' and new.status = 'archived' then
    new.archived_at := coalesce(new.archived_at, now());
    return new;
  end if;

  if old.status = 'archived' and new.status = 'active' then
    new.archived_at := null;
    return new;
  end if;

  raise exception 'Unsupported document lifecycle transition' using errcode = '23514';
end;
$$;

revoke all on function public.guard_document_archive_transition() from public;

drop trigger if exists documents_guard_archive_transition on public.documents;
create trigger documents_guard_archive_transition
before update of status, archived_at on public.documents
for each row execute function public.guard_document_archive_transition();

-- Keep the audit stream explicit: a restoration is not a generic metadata edit.
create or replace function public.audit_document_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    case
      when new.status = 'archived' and old.status <> 'archived' then 'document.archived'
      when new.status = 'active' and old.status = 'archived' then 'document.restored'
      else 'document.updated'
    end,
    'document',
    new.id,
    jsonb_build_object(
      'status', new.status,
      'title', new.title,
      'document_type', new.document_type,
      'archived_at', new.archived_at
    )
  );
  return new;
end;
$$;

revoke all on function public.audit_document_update() from public;
