-- Make the pgcrypto compatibility shims safe for invoker functions such as invitation creation.
-- Authenticated clients may hash caller-supplied data; anonymous direct execution stays denied.
alter function public.digest(bytea, text) security invoker;
alter function public.digest(text, text) security invoker;

revoke all on function public.digest(bytea, text) from public, anon;
revoke all on function public.digest(text, text) from public, anon;
grant execute on function public.digest(bytea, text) to authenticated, service_role;
grant execute on function public.digest(text, text) to authenticated, service_role;
