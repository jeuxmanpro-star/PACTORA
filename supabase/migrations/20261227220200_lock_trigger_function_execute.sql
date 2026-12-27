-- Trigger functions are database implementation details, not PostgREST RPC endpoints.
-- Existing triggers retain their behavior; new trigger creation still requires the owner to have EXECUTE.
do $$
declare
  function_row record;
begin
  for function_row in
    select p.oid::regprocedure::text as signature
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.prorettype='trigger'::regtype
  loop
    execute format(
      'revoke all on function %s from public, anon, authenticated',
      function_row.signature
    );
  end loop;
end
$$;
