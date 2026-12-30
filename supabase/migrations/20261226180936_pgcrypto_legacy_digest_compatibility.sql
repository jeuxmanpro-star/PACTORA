-- Preserve legacy security-definer RPCs that resolve digest() through search_path=pg_catalog,public.
-- The real pgcrypto extension lives in extensions; these private wrappers delegate to it.
create or replace function public.digest(data bytea, type text)
returns bytea
language sql
immutable
strict
parallel safe
security invoker
set search_path = pg_catalog, extensions
as $$
  select extensions.digest(data, type);
$$;

create or replace function public.digest(data text, type text)
returns bytea
language sql
immutable
strict
parallel safe
security invoker
set search_path = pg_catalog, extensions
as $$
  select extensions.digest(data, type);
$$;

revoke all on function public.digest(bytea, text) from public, anon;
grant execute on function public.digest(bytea, text) to authenticated, service_role;
revoke all on function public.digest(text, text) from public, anon;
grant execute on function public.digest(text, text) to authenticated, service_role;

comment on function public.digest(bytea, text) is
  'Private compatibility wrapper for legacy security-definer functions; delegates to extensions.digest.';
comment on function public.digest(text, text) is
  'Private compatibility wrapper for legacy security-definer functions; delegates to extensions.digest.';
