-- Transactional producers connecting core Pactora domains to the automation outbox.
-- Every event is emitted by a database trigger in the same transaction as its source change.
-- Payloads intentionally avoid contact PII, document content and payment references.

create or replace function public.emit_contact_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  emitted_type text;
  changed_fields text[] := array[]::text[];
begin
  if tg_op = 'INSERT' then
    emitted_type := 'contact.created';
    changed_fields := array['kind','display_name'];
  elsif old.archived_at is null and new.archived_at is not null then
    emitted_type := 'contact.archived';
    changed_fields := array['archived_at'];
  elsif old.archived_at is not null and new.archived_at is null then
    -- Restoration is deliberately not mapped to a different event family yet.
    return new;
  else
    if new.kind is distinct from old.kind then changed_fields := array_append(changed_fields,'kind'); end if;
    if new.display_name is distinct from old.display_name then changed_fields := array_append(changed_fields,'display_name'); end if;
    if new.email is distinct from old.email then changed_fields := array_append(changed_fields,'email'); end if;
    if new.phone is distinct from old.phone then changed_fields := array_append(changed_fields,'phone'); end if;
    if new.tax_identifier is distinct from old.tax_identifier then changed_fields := array_append(changed_fields,'tax_identifier'); end if;
    if new.address is distinct from old.address then changed_fields := array_append(changed_fields,'address'); end if;
    if new.notes is distinct from old.notes then changed_fields := array_append(changed_fields,'notes'); end if;
    if cardinality(changed_fields) = 0 then return new; end if;
    emitted_type := 'contact.updated';
  end if;

  perform public.enqueue_automation_event(
    new.organization_id, emitted_type, 'business_contact', new.id,
    jsonb_build_object('contact_kind',new.kind,'changed_fields',to_jsonb(changed_fields)),
    auth.uid(), null, null
  );
  return new;
end;
$$;
revoke all on function public.emit_contact_automation_event() from public;
create trigger business_contacts_automation_event
after insert or update on public.business_contacts
for each row execute function public.emit_contact_automation_event();


create or replace function public.emit_document_version_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  document_title text;
  document_kind text;
  emitted_type text;
begin
  select d.title,d.document_type into document_title,document_kind
  from public.documents d
  where d.id = new.document_id and d.organization_id = new.organization_id;
  if not found then
    raise exception 'Document version parent not found' using errcode = '23503';
  end if;

  emitted_type := case when new.version_number = 1
    then 'document.uploaded' else 'document.version_created' end;
  perform public.enqueue_automation_event(
    new.organization_id, emitted_type, 'document', new.document_id,
    jsonb_build_object(
      'document_type',document_kind,
      'version_number',new.version_number,
      'mime_type',new.mime_type,
      'byte_size',new.byte_size
    ),
    auth.uid(), null, null
  );
  return new;
end;
$$;
revoke all on function public.emit_document_version_automation_event() from public;
create trigger document_versions_automation_event
after insert on public.document_versions
for each row execute function public.emit_document_version_automation_event();


create or replace function public.emit_sales_document_lifecycle_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  emitted_type text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.document_type = 'quote' and old.status = 'sent' and new.status = 'accepted' then
    emitted_type := 'quote.accepted';
  elsif new.document_type = 'invoice' and new.status = 'overdue' then
    emitted_type := 'invoice.overdue';
  elsif new.document_type = 'credit_note' and old.status = 'draft' and new.status = 'sent' then
    emitted_type := 'credit_note.issued';
  else
    return new;
  end if;

  perform public.enqueue_automation_event(
    new.organization_id, emitted_type, 'sales_document', new.id,
    jsonb_build_object(
      'document_type',new.document_type,
      'document_number',new.document_number,
      'currency',new.currency,
      'total_minor',new.total_minor,
      'status',new.status
    ),
    auth.uid(), null, null
  );
  return new;
end;
$$;
revoke all on function public.emit_sales_document_lifecycle_automation_event() from public;
create trigger sales_document_lifecycle_automation_event
after update of status on public.sales_documents
for each row execute function public.emit_sales_document_lifecycle_automation_event();


create or replace function public.emit_sales_payment_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  document_number text;
begin
  select d.document_number into document_number
  from public.sales_documents d
  where d.id = new.sales_document_id and d.organization_id = new.organization_id;
  perform public.enqueue_automation_event(
    new.organization_id, 'payment.recorded', 'sales_payment', new.id,
    jsonb_build_object(
      'sales_document_id',new.sales_document_id,
      'document_number',document_number,
      'amount_minor',new.amount_minor,
      'currency',new.currency,
      'method',new.method
    ),
    auth.uid(), null, null
  );
  return new;
end;
$$;
revoke all on function public.emit_sales_payment_automation_event() from public;
create trigger sales_payments_automation_event
after insert on public.sales_payments
for each row execute function public.emit_sales_payment_automation_event();


create or replace function public.emit_sales_refund_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.enqueue_automation_event(
    new.organization_id, 'refund.recorded', 'sales_refund', new.id,
    jsonb_build_object(
      'sales_document_id',new.sales_document_id,
      'credit_note_id',new.credit_note_id,
      'amount_minor',new.amount_minor,
      'currency',new.currency,
      'method',new.method
    ),
    auth.uid(), null, null
  );
  return new;
end;
$$;
revoke all on function public.emit_sales_refund_automation_event() from public;
create trigger sales_refunds_automation_event
after insert on public.sales_refunds
for each row execute function public.emit_sales_refund_automation_event();


create or replace function public.emit_expense_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.status = 'draft' and new.status = 'approved' then
    perform public.enqueue_automation_event(
      new.organization_id, 'expense.approved', 'expense', new.id,
      jsonb_build_object(
        'expense_number',new.expense_number,
        'category',new.category,
        'total_minor',new.total_minor,
        'currency',new.currency,
        'due_date',new.due_date
      ),
      auth.uid(), null, null
    );
  end if;
  return new;
end;
$$;
revoke all on function public.emit_expense_automation_event() from public;
create trigger expenses_automation_event
after update of status on public.expenses
for each row execute function public.emit_expense_automation_event();


create or replace function public.emit_contract_approval_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  contract_number text;
begin
  select c.contract_number into contract_number
  from public.contracts c
  where c.id = new.contract_id and c.organization_id = new.organization_id;
  perform public.enqueue_automation_event(
    new.organization_id, 'contract.approval_requested', 'contract', new.contract_id,
    jsonb_build_object('approval_id',new.id,'contract_number',contract_number),
    new.requested_by, null, null
  );
  return new;
end;
$$;
revoke all on function public.emit_contract_approval_automation_event() from public;
create trigger contract_approvals_automation_event
after insert on public.contract_approvals
for each row execute function public.emit_contract_approval_automation_event();


create or replace function public.emit_contract_completed_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.status is distinct from new.status and new.status = 'completed' then
    perform public.enqueue_automation_event(
      new.organization_id, 'contract.completed', 'contract', new.id,
      jsonb_build_object(
        'contract_number',new.contract_number,
        'contract_type',new.contract_type,
        'currency',new.currency,
        'value_minor',new.value_minor
      ),
      auth.uid(), null, null
    );
  end if;
  return new;
end;
$$;
revoke all on function public.emit_contract_completed_automation_event() from public;
create trigger contracts_automation_completed_event
after update of status on public.contracts
for each row execute function public.emit_contract_completed_automation_event();


-- All domain producers are trigger-only. Browser clients cannot invoke them directly.

-- Enrich the original issue producer with stable financial/document context.
create or replace function public.emit_sales_document_issued_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  emitted_type text;
begin
  if old.status = 'draft' and new.status = 'sent'
     and new.document_type in ('invoice','quote') then
    emitted_type := case when new.document_type = 'invoice' then 'invoice.issued' else 'quote.issued' end;
    perform public.enqueue_automation_event(
      new.organization_id, emitted_type, 'sales_document', new.id,
      jsonb_build_object(
        'document_type',new.document_type,
        'document_number',new.document_number,
        'contact_id',new.contact_id,
        'currency',new.currency,
        'total_minor',new.total_minor,
        'due_date',new.due_date,
        'status',new.status
      ),
      auth.uid(), null, null
    );
  end if;
  return new;
end;
$$;
revoke all on function public.emit_sales_document_issued_automation_event() from public;


-- Time-based obligation events are produced by the existing daily contract-reminder cron.
-- A marker keyed by due date makes recovery/retries idempotent while allowing a changed due date
-- to produce a fresh lifecycle event.
create table public.automation_obligation_event_markers (
  organization_id uuid not null,
  contract_id uuid not null,
  obligation_id uuid not null,
  event_type text not null check (event_type in ('obligation.due_soon','obligation.overdue')),
  due_date date not null,
  created_at timestamptz not null default now(),
  primary key (organization_id,obligation_id,event_type,due_date),
  foreign key (obligation_id,contract_id,organization_id)
    references public.contract_obligations(id,contract_id,organization_id) on delete restrict
);
alter table public.automation_obligation_event_markers enable row level security;
revoke all on public.automation_obligation_event_markers from anon,authenticated,service_role;

create or replace function public.process_automation_obligation_events(
  target_today date default null,
  target_limit integer default 500
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  item record;
  local_today date;
  days_until_due integer;
  emitted_type text;
  inserted_count integer;
  processed_count integer := 0;
  emitted_count integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required to process obligation automation events'
      using errcode = '42501';
  end if;
  if target_limit is null or target_limit < 1 or target_limit > 5000 then
    raise exception 'Invalid obligation event batch size' using errcode = '22023';
  end if;

  for item in
    select o.id,o.organization_id,o.contract_id,o.title,o.obligation_type,
      o.status,o.due_date,c.contract_number,org.timezone
    from public.contract_obligations o
    join public.contracts c
      on c.id=o.contract_id and c.organization_id=o.organization_id
    join public.organizations org on org.id=o.organization_id
    where c.status='active'
      and o.status in ('open','in_progress')
      and o.due_date is not null
      and o.due_date <= coalesce(
        target_today,
        (now() at time zone coalesce(nullif(org.timezone,''),'UTC'))::date
      ) + 7
      and not exists (
        select 1 from public.automation_obligation_event_markers marker
        where marker.organization_id=o.organization_id
          and marker.obligation_id=o.id
          and marker.due_date=o.due_date
          and marker.event_type=case
            when o.due_date >= coalesce(
              target_today,
              (now() at time zone coalesce(nullif(org.timezone,''),'UTC'))::date
            ) then 'obligation.due_soon'
            else 'obligation.overdue'
          end
      )
    order by o.due_date,o.id
    limit target_limit
    for update of o skip locked
  loop
    processed_count := processed_count + 1;
    local_today := coalesce(
      target_today,
      (now() at time zone coalesce(nullif(item.timezone,''),'UTC'))::date
    );
    days_until_due := item.due_date-local_today;
    if days_until_due between 0 and 7 then
      emitted_type := 'obligation.due_soon';
    elsif days_until_due < 0 then
      emitted_type := 'obligation.overdue';
    else
      continue;
    end if;

    insert into public.automation_obligation_event_markers(
      organization_id,contract_id,obligation_id,event_type,due_date
    ) values (
      item.organization_id,item.contract_id,item.id,emitted_type,item.due_date
    ) on conflict do nothing;
    get diagnostics inserted_count = row_count;
    if inserted_count = 0 then continue; end if;

    perform public.enqueue_automation_event(
      item.organization_id,emitted_type,'contract_obligation',item.id,
      jsonb_build_object(
        'contract_id',item.contract_id,
        'contract_number',item.contract_number,
        'obligation_type',item.obligation_type,
        'title',item.title,
        'due_date',item.due_date,
        'days_until_due',days_until_due,
        'status',item.status
      ),
      null,null,null
    );
    emitted_count := emitted_count + 1;
  end loop;

  return jsonb_build_object(
    'obligations_scanned',processed_count,
    'automation_events_created',emitted_count
  );
end;
$$;
revoke all on function public.process_automation_obligation_events(date,integer) from public,anon,authenticated;
grant execute on function public.process_automation_obligation_events(date,integer) to service_role;

