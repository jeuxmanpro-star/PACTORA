\set ON_ERROR_STOP on

-- Numbering counters are internal implementation details. Direct Data API access
-- must remain unavailable even if a policy is accidentally added in the future.
do $test$
declare
  exposed_table text;
begin
  select format('%I', table_name)
  into exposed_table
  from (
    select unnest(array[
      'contract_sequences',
      'expense_sequences',
      'payment_receipt_sequences',
      'sales_document_sequences'
    ]) as table_name
  ) expected
  where has_table_privilege('anon', format('public.%I', table_name), 'SELECT')
     or has_table_privilege('anon', format('public.%I', table_name), 'INSERT')
     or has_table_privilege('anon', format('public.%I', table_name), 'UPDATE')
     or has_table_privilege('anon', format('public.%I', table_name), 'DELETE')
     or has_table_privilege('authenticated', format('public.%I', table_name), 'SELECT')
     or has_table_privilege('authenticated', format('public.%I', table_name), 'INSERT')
     or has_table_privilege('authenticated', format('public.%I', table_name), 'UPDATE')
     or has_table_privilege('authenticated', format('public.%I', table_name), 'DELETE')
  limit 1;

  if exposed_table is not null then
    raise exception 'Internal sequence table still grants direct API access: %', exposed_table;
  end if;
end;
$test$;
