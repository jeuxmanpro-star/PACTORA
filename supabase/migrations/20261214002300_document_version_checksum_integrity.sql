-- Every newly registered document version carries a server-computed SHA-256 digest.
-- Historical rows may remain NULL; new rows cannot be registered without a digest.
-- Version records are immutable once registered.

create or replace function public.guard_document_version_integrity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Document version records cannot be deleted' using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' then
    raise exception 'Document version records are immutable' using errcode = '23514';
  end if;

  if new.checksum_sha256 is null
     or new.checksum_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'A valid SHA-256 checksum is required for new document versions' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_document_version_integrity() from public;

create trigger document_versions_integrity_guard
before insert or update or delete on public.document_versions
for each row execute function public.guard_document_version_integrity();
