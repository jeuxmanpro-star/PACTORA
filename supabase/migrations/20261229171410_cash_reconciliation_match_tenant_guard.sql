-- Prevent SECURITY DEFINER reconciliation helpers from probing statement-line state
-- before enforcing the same manager boundary as the underlying allocation RPC.
create or replace function public.match_cash_reconciliation_line(
  target_organization_id uuid,
  target_line_id uuid,
  target_source_type text,
  target_movement_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  remaining bigint;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode = '42501';
  end if;

  select l.amount_minor - coalesce((
    select sum(a.amount_minor)
    from public.cash_reconciliation_line_allocations a
    where a.line_id = l.id
  ), 0)
    into remaining
  from public.cash_reconciliation_lines l
  where l.id = target_line_id
    and l.organization_id = target_organization_id;

  if remaining is null or remaining <= 0 then
    raise exception 'Statement line has no remaining amount' using errcode = '23514';
  end if;

  return public.allocate_cash_reconciliation_movement(
    target_organization_id,
    target_line_id,
    target_source_type,
    target_movement_id,
    remaining
  );
end;
$function$;
