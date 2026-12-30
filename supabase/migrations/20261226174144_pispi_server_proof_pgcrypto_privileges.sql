create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

do $$
declare
  installed_schema text;
begin
  select n.nspname into installed_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';

  if installed_schema is distinct from 'extensions' then
    execute 'alter extension pgcrypto set schema extensions';
  end if;
end;
$$;

grant usage on schema extensions to authenticated;
grant execute on function extensions.digest(bytea, text) to authenticated;

