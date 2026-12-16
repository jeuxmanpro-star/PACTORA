-- Bank statement reconciliation foundation.
-- Imported statement evidence is isolated from the operational financial ledgers.
-- Matching links statement lines to existing cash movements; it never posts money.

create table public.bank_reconciliation_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  account_id uuid not null,
  currency varchar(3) not null,
  period_start date not null,
  period_end date not null,
  opening_balance_minor bigint not null,
  closing_balance_minor bigint not null,
  file_name text not null,
  file_checksum_sha256 text not null,
  status text not null default 'open',
  imported_by uuid not null references auth.users(id) on delete restrict,
  imported_at timestamptz not null default now(),
  finalized_by uuid references auth.users(id) on delete restrict,
  finalized_at timestamptz,
  voided_by uuid references auth.users(id) on delete restrict,
  voided_at timestamptz,
  void_reason text,
  constraint bank_reconciliation_period check (period_start <= period_end),
  constraint bank_reconciliation_balances check (
    opening_balance_minor between -9007199254740991 and 9007199254740991
    and closing_balance_minor between -9007199254740991 and 9007199254740991
  ),
  constraint bank_reconciliation_file_name check (char_length(trim(file_name)) between 1 and 255),
  constraint bank_reconciliation_checksum check (file_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint bank_reconciliation_status check (status in ('open', 'finalized', 'voided')),
  constraint bank_reconciliation_lifecycle check (
    (status = 'open' and finalized_by is null and finalized_at is null and voided_by is null and voided_at is null and void_reason is null)
    or (status = 'finalized' and finalized_by is not null and finalized_at is not null and voided_by is null and voided_at is null and void_reason is null)
    or (status = 'voided' and voided_by is not null and voided_at is not null and char_length(trim(void_reason)) between 5 and 500)
  ),
  constraint bank_reconciliation_account_fk
    foreign key (account_id, organization_id, currency)
    references public.cash_accounts(id, organization_id, currency) on delete restrict,
  constraint bank_reconciliation_id_org_unique unique (id, organization_id)
);
create index bank_reconciliation_org_period_idx
  on public.bank_reconciliation_sessions (organization_id, period_start desc, period_end desc);
create index bank_reconciliation_account_period_idx
  on public.bank_reconciliation_sessions (account_id, period_start, period_end);

create table public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  row_ordinal integer not null,
  transaction_date date not null,
  amount_minor bigint not null,
  description text not null default '',
  reference text,
  created_at timestamptz not null default now(),
  constraint bank_statement_line_ordinal check (row_ordinal > 0),
  constraint bank_statement_line_amount check (
    amount_minor <> 0 and amount_minor between -9007199254740991 and 9007199254740991
  ),
  constraint bank_statement_line_description check (char_length(description) <= 2000),
  constraint bank_statement_line_reference check (reference is null or char_length(reference) <= 500),
  constraint bank_statement_line_session_fk
    foreign key (session_id, organization_id)
    references public.bank_reconciliation_sessions(id, organization_id) on delete restrict,
  constraint bank_statement_line_unique_ordinal unique (session_id, row_ordinal),
  constraint bank_statement_line_id_session_unique unique (id, session_id, organization_id)
);
create index bank_statement_lines_session_date_idx
  on public.bank_statement_lines (session_id, transaction_date, row_ordinal);

create table public.bank_statement_matches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  session_id uuid not null,
  statement_line_id uuid not null,
  movement_account_id uuid not null,
  movement_type text not null,
  movement_id uuid not null,
  matched_by uuid not null references auth.users(id) on delete restrict,
  matched_at timestamptz not null default now(),
  constraint bank_statement_match_movement_type check (
    movement_type in ('sales_payment', 'sales_refund', 'expense_payment', 'cash_transfer')
  ),
  constraint bank_statement_match_line_fk
    foreign key (statement_line_id, session_id, organization_id)
    references public.bank_statement_lines(id, session_id, organization_id) on delete restrict,
  constraint bank_statement_match_session_fk
    foreign key (session_id, organization_id)
    references public.bank_reconciliation_sessions(id, organization_id) on delete restrict,
  constraint bank_statement_match_unique_line unique (statement_line_id),
  constraint bank_statement_match_unique_movement
    unique (organization_id, movement_type, movement_id, movement_account_id)
);
create index bank_statement_matches_session_idx
  on public.bank_statement_matches (session_id, statement_line_id);

create or replace function public.guard_bank_statement_line_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'Imported bank statement lines are immutable'
      using errcode = '23514';
  end if;
  if not public.can_manage_org(new.organization_id) then
    raise exception 'A manager role is required to import a bank statement'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_bank_statement_line_immutable() from public;
create trigger bank_statement_lines_guard_immutable
before insert or update or delete on public.bank_statement_lines
for each row execute function public.guard_bank_statement_line_immutable();

create or replace function public.guard_bank_reconciliation_session_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Bank reconciliation sessions are historical records and cannot be deleted'
      using errcode = '23514';
  end if;
  if new.organization_id is distinct from old.organization_id
     or new.account_id is distinct from old.account_id
     or new.currency is distinct from old.currency
     or new.period_start is distinct from old.period_start
     or new.period_end is distinct from old.period_end
     or new.opening_balance_minor is distinct from old.opening_balance_minor
     or new.closing_balance_minor is distinct from old.closing_balance_minor
     or new.file_name is distinct from old.file_name
     or new.file_checksum_sha256 is distinct from old.file_checksum_sha256
     or new.imported_by is distinct from old.imported_by
     or new.imported_at is distinct from old.imported_at then
    raise exception 'Imported statement evidence is immutable'
      using errcode = '23514';
  end if;
  if old.status <> 'open' or not public.can_manage_org(old.organization_id) then
    raise exception 'Only an open reconciliation can change lifecycle state'
      using errcode = '42501';
  end if;
  if new.status = 'finalized' then
    if new.finalized_by is distinct from auth.uid() or new.finalized_at is null
       or new.voided_by is not null or new.voided_at is not null or new.void_reason is not null then
      raise exception 'Invalid reconciliation finalization metadata' using errcode = '23514';
    end if;
  elsif new.status = 'voided' then
    if new.voided_by is distinct from auth.uid() or new.voided_at is null
       or char_length(trim(coalesce(new.void_reason, ''))) not between 5 and 500
       or new.finalized_by is not null or new.finalized_at is not null then
      raise exception 'A void reason and actor are required' using errcode = '23514';
    end if;
  else
    raise exception 'Unsupported reconciliation lifecycle transition' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_bank_reconciliation_session_update() from public;
create trigger bank_reconciliation_sessions_guard_update
before update or delete on public.bank_reconciliation_sessions
for each row execute function public.guard_bank_reconciliation_session_update();

create or replace function public.guard_bank_statement_match()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  session_row public.bank_reconciliation_sessions%rowtype;
  line_row public.bank_statement_lines%rowtype;
  movement_row record;
begin
  if tg_op = 'DELETE' then
    select * into session_row from public.bank_reconciliation_sessions
    where id = old.session_id and organization_id = old.organization_id for update;
    if not found or session_row.status <> 'open'
       or not public.can_manage_org(old.organization_id) then
      raise exception 'Matches can only be removed from an open reconciliation by a manager'
        using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op <> 'INSERT' then
    raise exception 'Bank statement matches cannot be edited; remove and recreate while open'
      using errcode = '23514';
  end if;
  select * into session_row from public.bank_reconciliation_sessions
  where id = new.session_id and organization_id = new.organization_id for update;
  if not found or session_row.status <> 'open'
     or not public.can_manage_org(new.organization_id) then
    raise exception 'An open reconciliation and manager role are required'
      using errcode = '42501';
  end if;
  select * into line_row from public.bank_statement_lines
  where id = new.statement_line_id and session_id = new.session_id
    and organization_id = new.organization_id;
  if not found then
    raise exception 'Statement line not found in this reconciliation'
      using errcode = 'P0002';
  end if;
  if session_row.account_id is distinct from new.movement_account_id then
    raise exception 'The movement must belong to the bank account being reconciled'
      using errcode = '23514';
  end if;
  select * into movement_row from public.cash_account_movements m
  where m.organization_id = new.organization_id
    and m.account_id = new.movement_account_id
    and m.source_type = new.movement_type
    and m.movement_id = new.movement_id
    and m.currency = session_row.currency
    and m.movement_date between session_row.period_start and session_row.period_end;
  if not found then
    raise exception 'The selected PACTORA movement is outside this account, currency or statement period'
      using errcode = '23514';
  end if;
  if movement_row.amount_minor <> abs(line_row.amount_minor)
     or (movement_row.direction = 'in' and line_row.amount_minor < 0)
     or (movement_row.direction = 'out' and line_row.amount_minor > 0) then
    raise exception 'Statement amount or direction does not match the selected movement'
      using errcode = '23514';
  end if;
  if new.matched_by is distinct from auth.uid() then
    raise exception 'Match actor must be the authenticated user' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_bank_statement_match() from public;
create trigger bank_statement_matches_guard
before insert or update or delete on public.bank_statement_matches
for each row execute function public.guard_bank_statement_match();

alter table public.bank_reconciliation_sessions enable row level security;
alter table public.bank_statement_lines enable row level security;
alter table public.bank_statement_matches enable row level security;
revoke all on public.bank_reconciliation_sessions, public.bank_statement_lines, public.bank_statement_matches from anon, authenticated;
grant select on public.bank_reconciliation_sessions, public.bank_statement_lines, public.bank_statement_matches to authenticated;

create policy bank_reconciliation_sessions_select_managers
on public.bank_reconciliation_sessions for select to authenticated
using (public.can_manage_org(organization_id));
create policy bank_statement_lines_select_managers
on public.bank_statement_lines for select to authenticated
using (public.can_manage_org(organization_id));
create policy bank_statement_matches_select_managers
on public.bank_statement_matches for select to authenticated
using (public.can_manage_org(organization_id));

create or replace function public.create_bank_reconciliation_session(
  target_organization_id uuid,
  target_account_id uuid,
  target_period_start date,
  target_period_end date,
  target_opening_balance_minor bigint,
  target_closing_balance_minor bigint,
  target_file_name text,
  target_file_checksum_sha256 text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  account_row public.cash_accounts%rowtype;
  new_session_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to import a bank statement' using errcode = '42501';
  end if;
  if target_account_id is null or target_period_start is null or target_period_end is null
     or target_period_start > target_period_end
     or target_opening_balance_minor is null or target_closing_balance_minor is null
     or target_file_name is null or char_length(trim(target_file_name)) not between 1 and 255
     or target_file_checksum_sha256 is null or target_file_checksum_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid bank statement metadata' using errcode = '22023';
  end if;
  select * into account_row from public.cash_accounts
  where id = target_account_id and organization_id = target_organization_id
  for share;
  if not found or account_row.account_type <> 'bank' or account_row.status <> 'active' then
    raise exception 'An active bank account in this organization is required' using errcode = '23514';
  end if;
  if target_period_start < account_row.opening_balance_date then
    raise exception 'Statement period cannot precede the bank account opening date' using errcode = '23514';
  end if;

  insert into public.bank_reconciliation_sessions (
    organization_id, account_id, currency, period_start, period_end,
    opening_balance_minor, closing_balance_minor, file_name,
    file_checksum_sha256, imported_by
  ) values (
    target_organization_id, target_account_id, account_row.currency,
    target_period_start, target_period_end, target_opening_balance_minor,
    target_closing_balance_minor, trim(target_file_name),
    target_file_checksum_sha256, actor_id
  ) returning id into new_session_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'bank_statement.import_started',
    'bank_reconciliation_session', new_session_id,
    jsonb_build_object(
      'account_id', target_account_id, 'currency', account_row.currency,
      'period_start', target_period_start, 'period_end', target_period_end,
      'file_name', trim(target_file_name), 'file_checksum_sha256', target_file_checksum_sha256
    )
  );
  return new_session_id;
end;
$$;
revoke all on function public.create_bank_reconciliation_session(uuid, uuid, date, date, bigint, bigint, text, text) from public;
grant execute on function public.create_bank_reconciliation_session(uuid, uuid, date, date, bigint, bigint, text, text) to authenticated;

create or replace function public.import_bank_statement_lines(
  target_organization_id uuid,
  target_session_id uuid,
  target_lines jsonb
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  session_row public.bank_reconciliation_sessions%rowtype;
  item jsonb;
  item_count integer := 0;
  ordinal integer := 0;
  line_date date;
  line_amount bigint;
  line_description text;
  line_reference text;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Authentication and manager role are required' using errcode = '42501';
  end if;
  select * into session_row from public.bank_reconciliation_sessions
  where id = target_session_id and organization_id = target_organization_id
  for update;
  if not found or session_row.status <> 'open' then
    raise exception 'An open bank reconciliation is required' using errcode = '23514';
  end if;
  if jsonb_typeof(target_lines) <> 'array'
     or jsonb_array_length(target_lines) < 1
     or jsonb_array_length(target_lines) > 10000 then
    raise exception 'Statement must contain between 1 and 10000 rows' using errcode = '22023';
  end if;
  if exists (select 1 from public.bank_statement_lines l where l.session_id = target_session_id) then
    raise exception 'Statement lines have already been imported for this session' using errcode = '23514';
  end if;

  for item in select value from jsonb_array_elements(target_lines)
  loop
    ordinal := ordinal + 1;
    if jsonb_typeof(item) <> 'object'
       or coalesce(item->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
       or coalesce(item->>'amount_minor','') !~ '^-?\d{1,16}$'
       or char_length(coalesce(item->>'description','')) > 2000
       or char_length(coalesce(item->>'reference','')) > 500 then
      raise exception 'Invalid statement row at position %', ordinal using errcode = '22023';
    end if;
    begin
      line_date := (item->>'date')::date;
      line_amount := (item->>'amount_minor')::bigint;
    exception when others then
      raise exception 'Invalid date or amount at statement row %', ordinal using errcode = '22023';
    end;
    if line_date < session_row.period_start or line_date > session_row.period_end
       or line_amount = 0
       or line_amount not between -9007199254740991 and 9007199254740991 then
      raise exception 'Statement row % is outside the period or has an invalid amount', ordinal using errcode = '22023';
    end if;
    line_description := coalesce(item->>'description','');
    line_reference := nullif(item->>'reference','');
    insert into public.bank_statement_lines (
      session_id, organization_id, row_ordinal, transaction_date,
      amount_minor, description, reference
    ) values (
      target_session_id, target_organization_id, ordinal, line_date,
      line_amount, line_description, line_reference
    );
  end loop;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'bank_statement.lines_imported',
    'bank_reconciliation_session', target_session_id,
    jsonb_build_object('line_count', ordinal)
  );
  return ordinal;
end;
$$;
revoke all on function public.import_bank_statement_lines(uuid, uuid, jsonb) from public;
grant execute on function public.import_bank_statement_lines(uuid, uuid, jsonb) to authenticated;

create or replace function public.match_bank_statement_line(
  target_organization_id uuid,
  target_session_id uuid,
  target_statement_line_id uuid,
  target_movement_type text,
  target_movement_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  session_row public.bank_reconciliation_sessions%rowtype;
  new_match_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Authentication and manager role are required' using errcode = '42501';
  end if;
  select * into session_row from public.bank_reconciliation_sessions
  where id = target_session_id and organization_id = target_organization_id
  for update;
  if not found or session_row.status <> 'open' then
    raise exception 'An open bank reconciliation is required' using errcode = '23514';
  end if;
  insert into public.bank_statement_matches (
    organization_id, session_id, statement_line_id, movement_account_id,
    movement_type, movement_id, matched_by
  ) values (
    target_organization_id, target_session_id, target_statement_line_id,
    session_row.account_id, target_movement_type, target_movement_id, auth.uid()
  ) returning id into new_match_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'bank_statement.line_matched',
    'bank_statement_match', new_match_id,
    jsonb_build_object(
      'session_id', target_session_id, 'statement_line_id', target_statement_line_id,
      'movement_type', target_movement_type, 'movement_id', target_movement_id,
      'account_id', session_row.account_id
    )
  );
  return new_match_id;
end;
$$;
revoke all on function public.match_bank_statement_line(uuid, uuid, uuid, text, uuid) from public;
grant execute on function public.match_bank_statement_line(uuid, uuid, uuid, text, uuid) to authenticated;

create or replace function public.unmatch_bank_statement_line(
  target_organization_id uuid,
  target_match_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  match_row public.bank_statement_matches%rowtype;
  session_row public.bank_reconciliation_sessions%rowtype;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Authentication and manager role are required' using errcode = '42501';
  end if;
  select * into match_row from public.bank_statement_matches
  where id = target_match_id and organization_id = target_organization_id;
  if not found then
    raise exception 'Statement match not found' using errcode = 'P0002';
  end if;
  select * into session_row from public.bank_reconciliation_sessions
  where id = match_row.session_id and organization_id = target_organization_id
  for update;
  if not found or session_row.status <> 'open' then
    raise exception 'Only matches in an open reconciliation can be removed' using errcode = '23514';
  end if;
  delete from public.bank_statement_matches where id = target_match_id;
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'bank_statement.line_unmatched',
    'bank_statement_match', target_match_id,
    jsonb_build_object('session_id', match_row.session_id, 'statement_line_id', match_row.statement_line_id)
  );
end;
$$;
revoke all on function public.unmatch_bank_statement_line(uuid, uuid) from public;
grant execute on function public.unmatch_bank_statement_line(uuid, uuid) to authenticated;

create or replace function public.finalize_bank_reconciliation(
  target_organization_id uuid,
  target_session_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  session_row public.bank_reconciliation_sessions%rowtype;
  line_count integer;
  matched_count integer;
  calculated_closing numeric;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Authentication and manager role are required' using errcode = '42501';
  end if;
  select * into session_row from public.bank_reconciliation_sessions
  where id = target_session_id and organization_id = target_organization_id
  for update;
  if not found or session_row.status <> 'open' then
    raise exception 'An open bank reconciliation is required' using errcode = '23514';
  end if;
  select count(*)::integer, count(m.id)::integer,
         session_row.opening_balance_minor::numeric + coalesce(sum(l.amount_minor),0::numeric)
    into line_count, matched_count, calculated_closing
  from public.bank_statement_lines l
  left join public.bank_statement_matches m on m.statement_line_id = l.id
  where l.session_id = target_session_id;
  if line_count = 0 or matched_count <> line_count then
    raise exception 'Every statement line must be reviewed and matched before finalization' using errcode = '23514';
  end if;
  if calculated_closing <> session_row.closing_balance_minor::numeric then
    raise exception 'Statement closing balance does not equal opening balance plus imported movements' using errcode = '23514';
  end if;
  update public.bank_reconciliation_sessions
  set status = 'finalized', finalized_by = auth.uid(), finalized_at = now()
  where id = target_session_id;
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'bank_statement.reconciliation_finalized',
    'bank_reconciliation_session', target_session_id,
    jsonb_build_object('line_count', line_count, 'closing_balance_minor', calculated_closing)
  );
end;
$$;
revoke all on function public.finalize_bank_reconciliation(uuid, uuid) from public;
grant execute on function public.finalize_bank_reconciliation(uuid, uuid) to authenticated;

create or replace function public.void_bank_reconciliation(
  target_organization_id uuid,
  target_session_id uuid,
  target_reason text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  session_row public.bank_reconciliation_sessions%rowtype;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Authentication and manager role are required' using errcode = '42501';
  end if;
  if target_reason is null or char_length(trim(target_reason)) not between 5 and 500 then
    raise exception 'A void reason between 5 and 500 characters is required' using errcode = '22023';
  end if;
  select * into session_row from public.bank_reconciliation_sessions
  where id = target_session_id and organization_id = target_organization_id
  for update;
  if not found or session_row.status <> 'open' then
    raise exception 'Only an open reconciliation can be voided' using errcode = '23514';
  end if;
  update public.bank_reconciliation_sessions
  set status = 'voided', voided_by = auth.uid(), voided_at = now(), void_reason = trim(target_reason)
  where id = target_session_id;
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'bank_statement.reconciliation_voided',
    'bank_reconciliation_session', target_session_id,
    jsonb_build_object('reason', trim(target_reason))
  );
end;
$$;
revoke all on function public.void_bank_reconciliation(uuid, uuid, text) from public;
grant execute on function public.void_bank_reconciliation(uuid, uuid, text) to authenticated;
