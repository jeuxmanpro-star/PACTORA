create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to authenticated;
grant execute on function extensions.digest(bytea, text) to authenticated;
