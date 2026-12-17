-- Atomic CSV statement import. Imported rows remain statement evidence, never cash movements.
create unique index cash_reconciliation_lines_source_line_key_unique
  on public.cash_reconciliation_lines(reconciliation_id, source_line_key)
  where source_line_key is not null;

create or replace function public.import_cash_reconciliation_lines(
  target_organization_id uuid,
  target_reconciliation_id uuid,
  target_lines jsonb
) returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  reconciliation_row public.cash_reconciliations%rowtype;
  line_item jsonb;
  line_count integer;
  inserted_count integer;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_lines is null or jsonb_typeof(target_lines) is distinct from 'array' then
    raise exception 'Import must be a JSON array' using errcode='22023';
  end if;
  line_count := jsonb_array_length(target_lines);
  if line_count < 1 or line_count > 2000 then
    raise exception 'CSV import must contain between 1 and 2000 rows' using errcode='22023';
  end if;

  select * into reconciliation_row
  from public.cash_reconciliations
  where id=target_reconciliation_id and organization_id=target_organization_id
  for update;
  if not found then raise exception 'Reconciliation not found' using errcode='P0002'; end if;
  if reconciliation_row.status <> 'open' then
    raise exception 'Reconciliation is closed' using errcode='55000';
  end if;

  -- Validate every row before inserting any row. The transaction is all-or-nothing.
  for line_item in select value from jsonb_array_elements(target_lines)
  loop
    if jsonb_typeof(line_item) <> 'object'
      or coalesce(line_item->>'transaction_date','') !~ '^\d{4}-\d{2}-\d{2}$'
      or coalesce(line_item->>'description','') !~ '\S'
      or length(line_item->>'description') > 500
      or coalesce(line_item->>'direction','') not in ('in','out')
      or coalesce(line_item->>'amount_minor','') !~ '^[1-9][0-9]{0,18}$'
      or coalesce(line_item->>'currency','') <> reconciliation_row.currency
      or length(coalesce(line_item->>'external_reference','')) > 160
      or length(coalesce(line_item->>'source_line_key','')) > 160
      or coalesce(line_item->>'source_line_key','') !~ '\\S' then
      raise exception 'Invalid CSV statement row' using errcode='22023';
    end if;
    if (line_item->>'amount_minor')::numeric > 9223372036854775807
      or (line_item->>'transaction_date')::date not between reconciliation_row.period_start and reconciliation_row.period_end then
      raise exception 'CSV row amount or date is outside the permitted range' using errcode='22023';
    end if;
  end loop;

  if exists (
    select 1 from jsonb_to_recordset(target_lines) as x(
      external_reference text
    )
    where nullif(trim(x.external_reference),'') is not null
    group by lower(trim(x.external_reference)) having count(*) > 1
  ) then
    raise exception 'Duplicate external references in CSV file' using errcode='23505';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(target_lines) as x(external_reference text)
    join public.cash_reconciliation_lines existing
      on existing.reconciliation_id=target_reconciliation_id
      and lower(existing.external_reference)=lower(trim(x.external_reference))
    where nullif(trim(x.external_reference),'') is not null
  ) then
    raise exception 'External reference already imported in this reconciliation' using errcode='23505';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(target_lines) as x(source_line_key text)
    where nullif(trim(x.source_line_key),'') is not null
    group by trim(x.source_line_key) having count(*) > 1
  ) then
    raise exception 'Duplicate source rows in CSV file' using errcode='23505';
  end if;

  insert into public.cash_reconciliation_lines(
    organization_id,reconciliation_id,transaction_date,description,external_reference,
    direction,amount_minor,currency,source_line_key
  )
  select target_organization_id,target_reconciliation_id,
    x.transaction_date,x.description,nullif(trim(x.external_reference),''),
    x.direction,x.amount_minor,x.currency,nullif(trim(x.source_line_key),'')
  from jsonb_to_recordset(target_lines) as x(
    transaction_date date,
    description text,
    external_reference text,
    direction text,
    amount_minor bigint,
    currency text,
    source_line_key text
  );

  get diagnostics inserted_count = row_count;
  update public.cash_reconciliations set
    matched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=target_reconciliation_id and matched_source_type is not null),
    unmatched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=target_reconciliation_id and matched_source_type is null)
  where id=target_reconciliation_id;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_csv_imported',
    'cash_reconciliation',target_reconciliation_id,
    jsonb_build_object('line_count',inserted_count,'currency',reconciliation_row.currency));

  return inserted_count;
end;
$$;
revoke all on function public.import_cash_reconciliation_lines(uuid,uuid,jsonb) from public,anon;
grant execute on function public.import_cash_reconciliation_lines(uuid,uuid,jsonb) to authenticated;
