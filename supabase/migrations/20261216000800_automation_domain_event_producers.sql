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

