-- Connect real commercial and contract lifecycle changes to the durable webhook outbox.
-- Event payloads intentionally omit customer contact details, notes, and document line contents.

create or replace function public.enqueue_organization_webhook_event(
  p_organization_id uuid,
  p_event_type text,
  p_data jsonb,
  p_event_id uuid default gen_random_uuid()
) returns integer
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_payload jsonb; v_count integer;
begin
  if p_event_type not in (
    'document.created','document.issued','payment.recorded','contract.updated'
  ) then
    raise exception 'Unsupported business webhook event' using errcode='22023';
  end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' then
    raise exception 'Webhook event data must be an object' using errcode='22023';
  end if;
  v_payload:=jsonb_build_object(
    'id',p_event_id,'type',p_event_type,'created_at',now(),'data',p_data
  );
  insert into public.organization_webhook_deliveries(
    event_id,organization_id,endpoint_id,event_type,payload,status,next_attempt_at
  )
  select p_event_id,e.organization_id,e.id,p_event_type,v_payload,'pending',now()
  from public.organization_webhook_endpoints e
  where e.organization_id=p_organization_id and e.is_active
    and p_event_type=any(e.subscribed_events);
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
revoke all on function public.enqueue_organization_webhook_event(uuid,text,jsonb,uuid) from public,anon,authenticated;

-- The commercial creation RPC writes this audit row after the document and lines
-- have been created, so the event sees final totals and the allocated document number.
create or replace function public.enqueue_sales_audit_webhook()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare d public.sales_documents%rowtype; p public.sales_payments%rowtype; v_receipt text;
begin
  if new.action='sales_document.created' and new.entity_type='sales_document' and new.entity_id is not null then
    select * into d from public.sales_documents
      where id=new.entity_id and organization_id=new.organization_id;
    if found then
      perform public.enqueue_organization_webhook_event(
        new.organization_id,'document.created',
        jsonb_build_object(
          'document_id',d.id,'document_number',d.document_number,
          'document_type',d.document_type,'status',d.status,
          'currency',d.currency,'subtotal_minor',d.subtotal_minor,
          'tax_minor',d.tax_minor,'total_minor',d.total_minor,
          'issue_date',d.issue_date,'due_date',d.due_date
        )
      );
    end if;
  elsif new.action='payment.recorded' and new.entity_type='sales_payment' and new.entity_id is not null then
    select * into p from public.sales_payments
      where id=new.entity_id and organization_id=new.organization_id;
    if found then
      select r.receipt_number into v_receipt from public.payment_receipts r
        where r.sales_payment_id=p.id and r.organization_id=p.organization_id;
      perform public.enqueue_organization_webhook_event(
        new.organization_id,'payment.recorded',
        jsonb_build_object(
          'payment_id',p.id,'document_id',p.sales_document_id,
          'amount_minor',p.amount_minor,'currency',p.currency,
          'payment_date',p.payment_date,'method',p.method,
          'reference',p.reference,'receipt_number',v_receipt
        )
      );
    end if;
  end if;
  return new;
end;
$function$;
drop trigger if exists organization_sales_audit_webhook_outbox on public.audit_logs;
create trigger organization_sales_audit_webhook_outbox
after insert on public.audit_logs
for each row when (new.action in ('sales_document.created','payment.recorded'))
execute function public.enqueue_sales_audit_webhook();
revoke all on function public.enqueue_sales_audit_webhook() from public,anon,authenticated;

-- A transition from draft to sent is PACTORA's document issuance boundary.
create or replace function public.enqueue_sales_document_issued_webhook()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
begin
  if old.status is distinct from new.status and old.status='draft' and new.status='sent' then
    perform public.enqueue_organization_webhook_event(
      new.organization_id,'document.issued',
      jsonb_build_object(
        'document_id',new.id,'document_number',new.document_number,
        'document_type',new.document_type,'status',new.status,
        'currency',new.currency,'total_minor',new.total_minor,
        'issue_date',new.issue_date,'due_date',new.due_date
      )
    );
  end if;
  return new;
end;
$function$;
drop trigger if exists sales_documents_webhook_issued on public.sales_documents;
create trigger sales_documents_webhook_issued
after update of status on public.sales_documents
for each row execute function public.enqueue_sales_document_issued_webhook();
revoke all on function public.enqueue_sales_document_issued_webhook() from public,anon,authenticated;

-- Contract event rows are already append-only and written transactionally by
-- PACTORA's contract RPCs. Only lifecycle changes are exposed externally.
create or replace function public.enqueue_contract_lifecycle_webhook()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare c public.contracts%rowtype;
begin
  if new.event_type not in ('contract.created','contract.status_changed','obligation.status_changed') then
    return new;
  end if;
  select * into c from public.contracts
    where id=new.contract_id and organization_id=new.organization_id;
  if not found then return new; end if;
  perform public.enqueue_organization_webhook_event(
    new.organization_id,'contract.updated',
    jsonb_build_object(
      'contract_id',c.id,'contract_number',c.contract_number,
      'title',c.title,'status',c.status,'event_kind',new.event_type,
      'obligation_id',new.obligation_id,'change',new.details
    )
  );
  return new;
end;
$function$;
drop trigger if exists contract_lifecycle_webhook_outbox on public.contract_events;
create trigger contract_lifecycle_webhook_outbox
after insert on public.contract_events
for each row execute function public.enqueue_contract_lifecycle_webhook();
revoke all on function public.enqueue_contract_lifecycle_webhook() from public,anon,authenticated;

-- Keep the helper callable only from trusted trigger functions (owner execution).
