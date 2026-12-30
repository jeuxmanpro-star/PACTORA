-- Contracts and obligations: controlled, tenant-scoped operational commitments.
-- This migration stores contract records and obligation state, not legal signatures.
create table public.contract_sequences (
  organization_id uuid not null references public.organizations(id) on delete restrict,
  sequence_year integer not null check (sequence_year between 2000 and 9999),
  last_value bigint not null default 0 check (last_value >= 0),
  primary key (organization_id, sequence_year)
);

create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  contract_number text not null,
  title text not null check (char_length(btrim(title)) between 2 and 180),
  counterparty_name text not null check (char_length(btrim(counterparty_name)) between 2 and 180),
  contract_type text not null default 'service'
    check (contract_type in ('service','sale','purchase','employment','partnership','lease','other')),
  status text not null default 'draft'
    check (status in ('draft','active','completed','terminated','archived')),
  currency varchar(3) not null check (currency ~ '^[A-Z]{3}$'),
  value_minor bigint check (value_minor is null or value_minor between 0 and 9007199254740991),
  start_date date,
  end_date date,
  owner_user_id uuid references auth.users(id) on delete set null,
  notes text check (notes is null or char_length(notes) <= 5000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, contract_number),
  unique (id, organization_id),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index contracts_org_status_idx on public.contracts(organization_id, status, created_at desc);

create table public.contract_obligations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  contract_id uuid not null,
  title text not null check (char_length(btrim(title)) between 2 and 180),
  description text check (description is null or char_length(description) <= 3000),
  obligation_type text not null default 'deliverable'
    check (obligation_type in ('deliverable','payment','milestone','compliance','renewal','other')),
  status text not null default 'open'
    check (status in ('open','in_progress','fulfilled','waived','cancelled')),
  due_date date,
  amount_minor bigint check (amount_minor is null or amount_minor between 0 and 9007199254740991),
  currency varchar(3),
  responsible_user_id uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  completed_by uuid references auth.users(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contract_obligations_contract_fk
    foreign key (contract_id, organization_id)
    references public.contracts(id, organization_id) on delete restrict,
  unique (id, contract_id, organization_id),
  check ((amount_minor is null and currency is null) or (amount_minor is not null and currency ~ '^[A-Z]{3}$')),
  check ((status = 'fulfilled' and completed_at is not null and completed_by is not null)
      or (status <> 'fulfilled' and completed_at is null and completed_by is null))
);
create index contract_obligations_org_due_idx
  on public.contract_obligations(organization_id, due_date, status);

create table public.contract_evidence (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  contract_id uuid not null,
  obligation_id uuid,
  evidence_type text not null check (evidence_type in ('note','url','document_reference')),
  label text not null check (char_length(btrim(label)) between 2 and 180),
  reference text not null check (char_length(btrim(reference)) between 1 and 2048),
  added_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint contract_evidence_contract_fk
    foreign key (contract_id, organization_id)
    references public.contracts(id, organization_id) on delete restrict,
  constraint contract_evidence_obligation_fk
    foreign key (obligation_id, contract_id, organization_id)
    references public.contract_obligations(id, contract_id, organization_id) on delete restrict
);
create index contract_evidence_contract_idx on public.contract_evidence(contract_id, created_at desc);

create table public.contract_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  contract_id uuid not null,
  obligation_id uuid,
  event_type text not null check (event_type in (
    'contract.created','contract.status_changed','obligation.created',
    'obligation.status_changed','evidence.added'
  )),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (contract_id, organization_id)
    references public.contracts(id, organization_id) on delete restrict,
  foreign key (obligation_id, contract_id, organization_id)
    references public.contract_obligations(id, contract_id, organization_id) on delete restrict
);
create index contract_events_contract_idx on public.contract_events(contract_id, created_at desc);

create or replace function public.guard_contract_event_immutable()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Contract event history is append-only' using errcode = '23514';
end;
$$;
revoke all on function public.guard_contract_event_immutable() from public;
create trigger contract_events_immutable
before update or delete on public.contract_events
for each row execute function public.guard_contract_event_immutable();

create or replace function public.guard_contract_evidence_insert()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.can_manage_org(new.organization_id) then
    raise exception 'A manager role is required to add contract evidence' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_contract_evidence_insert() from public;
create trigger contract_evidence_insert_guard
before insert on public.contract_evidence
for each row execute function public.guard_contract_evidence_insert();

alter table public.contracts enable row level security;
alter table public.contract_obligations enable row level security;
alter table public.contract_evidence enable row level security;
alter table public.contract_events enable row level security;
revoke all on public.contracts, public.contract_obligations, public.contract_evidence, public.contract_events from anon, authenticated;
grant select on public.contracts, public.contract_obligations, public.contract_evidence, public.contract_events to authenticated;
create policy contracts_select_managers on public.contracts
for select to authenticated using (public.can_manage_org(organization_id));
create policy contract_obligations_select_managers on public.contract_obligations
for select to authenticated using (public.can_manage_org(organization_id));
create policy contract_evidence_select_managers on public.contract_evidence
for select to authenticated using (public.can_manage_org(organization_id));
create policy contract_events_select_managers on public.contract_events
for select to authenticated using (public.can_manage_org(organization_id));

create or replace function public.create_contract_with_obligations(
  target_organization_id uuid,
  target_title text,
  target_counterparty_name text,
  target_contract_type text,
  target_currency varchar,
  target_value_minor bigint,
  target_start_date date,
  target_end_date date,
  target_owner_user_id uuid,
  target_notes text,
  target_obligations jsonb default '[]'::jsonb
)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  contract_id uuid;
  contract_sequence_year integer := extract(year from coalesce(target_start_date, current_date))::integer;
  next_number bigint;
  item jsonb;
  obligation_id uuid;
  obligation_title text;
  obligation_type text;
  obligation_due date;
  obligation_amount bigint;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to create contracts' using errcode = '42501';
  end if;
  if target_title is null or char_length(btrim(target_title)) not between 2 and 180
     or target_counterparty_name is null or char_length(btrim(target_counterparty_name)) not between 2 and 180
     or target_contract_type not in ('service','sale','purchase','employment','partnership','lease','other')
     or target_currency is null or upper(target_currency) !~ '^[A-Z]{3}$'
     or (target_value_minor is not null and target_value_minor not between 0 and 9007199254740991)
     or (target_end_date is not null and target_start_date is not null and target_end_date < target_start_date)
     or (target_notes is not null and char_length(target_notes) > 5000)
     or (target_owner_user_id is not null and not exists (
       select 1 from public.organization_memberships m
       where m.organization_id = target_organization_id
         and m.user_id = target_owner_user_id and m.status = 'active'
     ))
     or target_obligations is null or jsonb_typeof(target_obligations) <> 'array'
     or jsonb_array_length(target_obligations) > 50 then
    raise exception 'Invalid contract details' using errcode = '22023';
  end if;

  insert into public.contract_sequences(organization_id, sequence_year, last_value)
  values (target_organization_id, contract_sequence_year, 1)
  on conflict (organization_id, sequence_year)
  do update set last_value = public.contract_sequences.last_value + 1
  returning last_value into next_number;

  insert into public.contracts(
    organization_id, contract_number, title, counterparty_name, contract_type,
    currency, value_minor, start_date, end_date, owner_user_id, notes, created_by
  ) values (
    target_organization_id,
    'CTR-' || contract_sequence_year::text || '-' || lpad(next_number::text, 5, '0'),
    btrim(target_title), btrim(target_counterparty_name), target_contract_type,
    upper(target_currency), target_value_minor, target_start_date, target_end_date,
    target_owner_user_id, nullif(btrim(target_notes), ''), actor_id
  ) returning id into contract_id;

  insert into public.contract_events(organization_id, contract_id, event_type, actor_user_id, details)
  values (target_organization_id, contract_id, 'contract.created', actor_id,
    jsonb_build_object('contract_number', 'CTR-' || contract_sequence_year::text || '-' || lpad(next_number::text, 5, '0')));
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, actor_id, 'contract.created', 'contract', contract_id,
    jsonb_build_object('contract_number', 'CTR-' || contract_sequence_year::text || '-' || lpad(next_number::text, 5, '0')));

  for item in select value from jsonb_array_elements(target_obligations)
  loop
    obligation_title := item ->> 'title';
    obligation_type := coalesce(item ->> 'obligation_type', 'deliverable');
    obligation_due := nullif(item ->> 'due_date', '')::date;
    obligation_amount := nullif(item ->> 'amount_minor', '')::bigint;
    if obligation_title is null or char_length(btrim(obligation_title)) not between 2 and 180
       or obligation_type not in ('deliverable','payment','milestone','compliance','renewal','other')
       or (obligation_amount is not null and obligation_amount not between 0 and 9007199254740991) then
      raise exception 'Invalid contract obligation' using errcode = '22023';
    end if;
    insert into public.contract_obligations(
      organization_id, contract_id, title, description, obligation_type,
      due_date, amount_minor, currency, responsible_user_id, created_by
    ) values (
      target_organization_id, contract_id, btrim(obligation_title),
      nullif(btrim(item ->> 'description'), ''), obligation_type, obligation_due,
      obligation_amount, case when obligation_amount is null then null else upper(target_currency) end,
      actor_id, actor_id
    ) returning id into obligation_id;
    insert into public.contract_events(
      organization_id, contract_id, obligation_id, event_type, actor_user_id, details
    ) values (
      target_organization_id, contract_id, obligation_id, 'obligation.created', actor_id,
      jsonb_build_object('title', btrim(obligation_title), 'due_date', obligation_due)
    );
  end loop;
  return contract_id;
end;
$$;
revoke all on function public.create_contract_with_obligations(uuid,text,text,text,varchar,bigint,date,date,uuid,text,jsonb) from public;
grant execute on function public.create_contract_with_obligations(uuid,text,text,text,varchar,bigint,date,date,uuid,text,jsonb) to authenticated;

create or replace function public.change_contract_status(
  target_organization_id uuid,
  target_contract_id uuid,
  target_status text
)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  contract_row public.contracts%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to change contract status' using errcode = '42501';
  end if;
  if target_status not in ('active','completed','terminated','archived') then
    raise exception 'Invalid contract status transition' using errcode = '22023';
  end if;
  select * into contract_row from public.contracts
  where id = target_contract_id and organization_id = target_organization_id
  for update;
  if not found then raise exception 'Contract not found' using errcode = 'P0002'; end if;
  if contract_row.status = 'draft' and target_status not in ('active','archived')
     or contract_row.status = 'active' and target_status not in ('completed','terminated','archived')
     or contract_row.status in ('completed','terminated','archived') then
    raise exception 'Contract status transition is not permitted' using errcode = '23514';
  end if;
  if target_status = 'completed' and exists (
    select 1 from public.contract_obligations o
    where o.contract_id = target_contract_id
      and o.organization_id = target_organization_id
      and o.status in ('open','in_progress')
  ) then
    raise exception 'All open obligations must be fulfilled, waived or cancelled before completion'
      using errcode = '23514';
  end if;
  update public.contracts set status = target_status, updated_at = now()
  where id = target_contract_id;
  insert into public.contract_events(organization_id, contract_id, event_type, actor_user_id, details)
  values (target_organization_id, target_contract_id, 'contract.status_changed', auth.uid(),
    jsonb_build_object('from', contract_row.status, 'to', target_status));
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, auth.uid(), 'contract.status_changed', 'contract', target_contract_id,
    jsonb_build_object('from', contract_row.status, 'to', target_status));
end;
$$;
revoke all on function public.change_contract_status(uuid,uuid,text) from public;
grant execute on function public.change_contract_status(uuid,uuid,text) to authenticated;

create or replace function public.change_contract_obligation_status(
  target_organization_id uuid,
  target_obligation_id uuid,
  target_status text
)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  obligation_row public.contract_obligations%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to update obligations' using errcode = '42501';
  end if;
  if target_status not in ('open','in_progress','fulfilled','waived','cancelled') then
    raise exception 'Invalid obligation status' using errcode = '22023';
  end if;
  select * into obligation_row from public.contract_obligations
  where id = target_obligation_id and organization_id = target_organization_id
  for update;
  if not found then raise exception 'Obligation not found' using errcode = 'P0002'; end if;
  if obligation_row.status in ('fulfilled','waived','cancelled') then
    raise exception 'A closed obligation cannot be reopened or changed' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.contracts c
    where c.id = obligation_row.contract_id and c.organization_id = target_organization_id
      and c.status in ('completed','terminated','archived')
  ) then
    raise exception 'Obligations on a closed contract cannot be changed' using errcode = '23514';
  end if;
  update public.contract_obligations
  set status = target_status,
      completed_at = case when target_status = 'fulfilled' then now() else null end,
      completed_by = case when target_status = 'fulfilled' then auth.uid() else null end,
      updated_at = now()
  where id = target_obligation_id;
  insert into public.contract_events(organization_id, contract_id, obligation_id, event_type, actor_user_id, details)
  values (target_organization_id, obligation_row.contract_id, target_obligation_id,
    'obligation.status_changed', auth.uid(),
    jsonb_build_object('from', obligation_row.status, 'to', target_status));
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, auth.uid(), 'obligation.status_changed', 'contract_obligation', target_obligation_id,
    jsonb_build_object('contract_id', obligation_row.contract_id, 'from', obligation_row.status, 'to', target_status));
end;
$$;
revoke all on function public.change_contract_obligation_status(uuid,uuid,text) from public;
grant execute on function public.change_contract_obligation_status(uuid,uuid,text) to authenticated;

create or replace function public.add_contract_evidence(
  target_organization_id uuid,
  target_contract_id uuid,
  target_obligation_id uuid,
  target_evidence_type text,
  target_label text,
  target_reference text
)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare evidence_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to add evidence' using errcode = '42501';
  end if;
  if target_evidence_type not in ('note','url','document_reference')
     or target_label is null or char_length(btrim(target_label)) not between 2 and 180
     or target_reference is null or char_length(btrim(target_reference)) not between 1 and 2048
     or (target_evidence_type = 'url' and target_reference !~ '^https?://') then
    raise exception 'Invalid evidence details' using errcode = '22023';
  end if;
  if not exists(select 1 from public.contracts c where c.id = target_contract_id and c.organization_id = target_organization_id) then
    raise exception 'Contract not found' using errcode = 'P0002';
  end if;
  if target_obligation_id is not null and not exists(
    select 1 from public.contract_obligations o
    where o.id = target_obligation_id and o.contract_id = target_contract_id and o.organization_id = target_organization_id
  ) then
    raise exception 'Obligation does not belong to this contract' using errcode = '23503';
  end if;
  insert into public.contract_evidence(
    organization_id, contract_id, obligation_id, evidence_type, label, reference, added_by
  ) values (
    target_organization_id, target_contract_id, target_obligation_id,
    target_evidence_type, btrim(target_label), btrim(target_reference), auth.uid()
  ) returning id into evidence_id;
  insert into public.contract_events(organization_id, contract_id, obligation_id, event_type, actor_user_id, details)
  values (target_organization_id, target_contract_id, target_obligation_id, 'evidence.added', auth.uid(),
    jsonb_build_object('evidence_id', evidence_id, 'evidence_type', target_evidence_type, 'label', btrim(target_label)));
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, auth.uid(), 'contract.evidence_added', 'contract_evidence', evidence_id,
    jsonb_build_object('contract_id', target_contract_id, 'obligation_id', target_obligation_id, 'evidence_type', target_evidence_type));
  return evidence_id;
end;
$$;
revoke all on function public.add_contract_evidence(uuid,uuid,uuid,text,text,text) from public;
grant execute on function public.add_contract_evidence(uuid,uuid,uuid,text,text,text) to authenticated;
