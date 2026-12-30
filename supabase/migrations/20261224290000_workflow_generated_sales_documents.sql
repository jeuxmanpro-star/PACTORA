-- Create genuine sales documents from trusted automation runs.
-- Payment receipts remain immutable and are issued only by the confirmed-payment trigger.
alter table public.sales_documents
  add column source_workflow_run_id uuid references public.organization_workflow_runs(id) on delete restrict,
  add column source_workflow_node_id text;
alter table public.sales_documents
  add constraint sales_documents_workflow_origin check (
    (source_workflow_run_id is null and source_workflow_node_id is null)
    or (source_workflow_run_id is not null and source_workflow_node_id is not null)
  );
create unique index sales_documents_workflow_step_once
  on public.sales_documents(source_workflow_run_id, source_workflow_node_id)
  where source_workflow_run_id is not null;

create or replace function public.assign_sales_document_number()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare prefix text; issued_number bigint; issued_year integer;
begin
  if new.document_number is distinct from 'AUTO' then return new; end if;
  if coalesce(auth.role(), '') <> 'service_role' and not public.can_edit_org(new.organization_id) then
    raise exception 'An editable organization role is required to allocate a document number' using errcode = '42501';
  end if;
  issued_year := extract(year from new.issue_date)::integer;
  prefix := case new.document_type
    when 'quote' then 'DEV' when 'invoice' then 'FAC' when 'proforma' then 'PRO'
    when 'credit_note' then 'AVO' when 'purchase_order' then 'BC' when 'delivery_note' then 'BL' else null end;
  if prefix is null then raise exception 'Unsupported sales document type for numbering' using errcode = '22023'; end if;
  insert into public.sales_document_sequences(organization_id, document_type, document_year, last_issued)
  values (new.organization_id, new.document_type, issued_year, 1)
  on conflict (organization_id, document_type, document_year)
  do update set last_issued = public.sales_document_sequences.last_issued + 1, updated_at = now()
  returning last_issued into issued_number;
  new.document_number := prefix || '-' || issued_year::text || '-' ||
    lpad(issued_number::text, greatest(5, length(issued_number::text)), '0');
  return new;
end;
$$;
revoke all on function public.assign_sales_document_number() from public;

create or replace function public.create_sales_document_from_automation(
  p_organization_id uuid, p_workflow_id uuid, p_run_id uuid, p_node_id text,
  p_document_type text, p_contact_id uuid, p_currency text, p_issue_date date,
  p_due_date date, p_notes text, p_lines jsonb
)
returns table(document_id uuid, document_number text, was_created boolean)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid; new_id uuid; final_number text; line_item jsonb; line_position integer := 0;
  line_description text; line_quantity numeric; line_price bigint; line_tax numeric;
begin
  if p_organization_id is null or p_workflow_id is null or p_run_id is null
     or p_node_id is null or char_length(p_node_id) not between 1 and 160 then
    raise exception 'Automation origin is incomplete' using errcode = '22023';
  end if;
  if p_document_type not in ('quote','invoice','proforma') then
    raise exception 'Automation can create quotes, invoices or pro forma invoices only' using errcode = '22023';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' or p_issue_date is null
     or (p_due_date is not null and p_due_date < p_issue_date)
     or (p_notes is not null and char_length(p_notes) > 10000) then
    raise exception 'Invalid document currency, dates or notes' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 100 then
    raise exception 'A document must contain between 1 and 100 lines' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organization_workflows w where w.id=p_workflow_id and w.organization_id=p_organization_id)
     or not exists (select 1 from public.organization_workflow_runs r where r.id=p_run_id and r.workflow_id=p_workflow_id and r.organization_id=p_organization_id) then
    raise exception 'Workflow execution does not belong to this organization' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_run_id::text || ':' || p_node_id, 0));
  select d.id,d.document_number into new_id,final_number from public.sales_documents d
    where d.source_workflow_run_id=p_run_id and d.source_workflow_node_id=p_node_id;
  if found then return query select new_id,final_number,false; return; end if;

  select r.started_by into actor_id from public.organization_workflow_runs r where r.id=p_run_id and r.organization_id=p_organization_id;
  if actor_id is null or not exists (
    select 1 from public.organization_memberships m where m.organization_id=p_organization_id
      and m.user_id=actor_id and m.status='active' and m.role <> 'viewer'
  ) then
    select m.user_id into actor_id from public.organization_memberships m
    where m.organization_id=p_organization_id and m.status='active'
      and m.role in ('owner','admin','manager','member')
    order by case m.role when 'owner' then 1 when 'admin' then 2 when 'manager' then 3 else 4 end,m.joined_at limit 1;
  end if;
  if actor_id is null then raise exception 'No active editor can own the generated document' using errcode = '42501'; end if;
  if p_contact_id is not null and not exists (
    select 1 from public.business_contacts c where c.id=p_contact_id and c.organization_id=p_organization_id and c.archived_at is null
  ) then raise exception 'Contact does not belong to this organization or is archived' using errcode = '23503'; end if;

  insert into public.sales_documents(organization_id,contact_id,document_number,document_type,status,
    issue_date,due_date,currency,notes,created_by,source_workflow_run_id,source_workflow_node_id)
  values (p_organization_id,p_contact_id,'AUTO',p_document_type,'draft',p_issue_date,p_due_date,
    p_currency,p_notes,actor_id,p_run_id,p_node_id)
  returning id,sales_documents.document_number into new_id,final_number;

  for line_item in select value from jsonb_array_elements(p_lines) loop
    line_position := line_position + 1;
    if jsonb_typeof(line_item) <> 'object' then raise exception 'Each document line must be an object' using errcode = '22023'; end if;
    line_description := nullif(trim(line_item->>'description'),'');
    line_quantity := (line_item->>'quantity')::numeric;
    line_price := (line_item->>'unit_price_minor')::bigint;
    line_tax := coalesce((line_item->>'tax_rate')::numeric,0);
    if line_description is null or char_length(line_description)>500 or line_quantity<=0 or line_quantity>1000000
       or line_quantity*1000<>trunc(line_quantity*1000) or line_price<0 or line_price>9007199254740991
       or line_tax<0 or line_tax>100 then
      raise exception 'A document line contains invalid values' using errcode = '22023';
    end if;
    insert into public.sales_document_lines(organization_id,sales_document_id,position,description,quantity,unit_price_minor,tax_rate)
    values (p_organization_id,new_id,line_position,line_description,line_quantity,line_price,line_tax);
  end loop;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values (p_organization_id,actor_id,'sales_document.created_by_automation','sales_document',new_id,
    jsonb_build_object('document_number',final_number,'document_type',p_document_type,
      'workflow_id',p_workflow_id,'workflow_run_id',p_run_id,'workflow_node_id',p_node_id));
  return query select new_id,final_number,true;
end;
$$;
revoke all on function public.create_sales_document_from_automation(uuid,uuid,uuid,text,text,uuid,text,date,date,text,jsonb) from public,anon,authenticated;
grant execute on function public.create_sales_document_from_automation(uuid,uuid,uuid,text,text,uuid,text,date,date,text,jsonb) to service_role;
