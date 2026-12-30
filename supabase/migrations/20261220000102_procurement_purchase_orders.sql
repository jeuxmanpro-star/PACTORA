-- Procurement: purchase orders, independent approval, controlled issue and immutable goods receipts.
create table public.purchase_order_sequences (
  organization_id uuid not null references public.organizations(id) on delete restrict,
  order_year integer not null,
  last_issued bigint not null default 0,
  primary key (organization_id, order_year),
  constraint purchase_order_sequences_year check (order_year between 1900 and 9999),
  constraint purchase_order_sequences_counter check (last_issued >= 0)
);
alter table public.purchase_order_sequences enable row level security;

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  supplier_contact_id uuid not null,
  order_number text not null,
  description text not null,
  status text not null default 'draft',
  currency varchar(3) not null,
  issue_date date not null default current_date,
  expected_date date,
  subtotal_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  total_minor bigint not null default 0,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  submitted_at timestamptz,
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  issued_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint purchase_orders_supplier_fk foreign key (supplier_contact_id, organization_id)
    references public.business_contacts(id, organization_id) on delete restrict,
  constraint purchase_orders_id_org_unique unique (id, organization_id),
  constraint purchase_orders_number_unique unique (organization_id, order_number),
  constraint purchase_orders_number_length check (char_length(trim(order_number)) between 1 and 80),
  constraint purchase_orders_description check (char_length(trim(description)) between 2 and 240),
  constraint purchase_orders_status check (status in ('draft','pending_approval','approved','issued','partially_received','received','cancelled')),
  constraint purchase_orders_currency check (currency ~ '^[A-Z]{3}$'),
  constraint purchase_orders_amounts check (subtotal_minor >= 0 and tax_minor >= 0 and total_minor = subtotal_minor + tax_minor),
  constraint purchase_orders_positive_total check (total_minor > 0 or status = 'draft'),
  constraint purchase_orders_dates check (expected_date is null or expected_date >= issue_date),
  constraint purchase_orders_notes check (notes is null or char_length(notes) <= 5000),
  constraint purchase_orders_approval_pair check (
    (status in ('draft','pending_approval','cancelled') and approved_by is null and approved_at is null)
    or (status in ('approved','issued','partially_received','received') and approved_by is not null and approved_at is not null)
  ),
  constraint purchase_orders_submission_pair check (
    (status = 'draft' and submitted_at is null)
    or (status <> 'draft' and submitted_at is not null)
  ),
  constraint purchase_orders_issue_pair check (
    (status in ('issued','partially_received','received') and issued_at is not null)
    or (status not in ('issued','partially_received','received') and issued_at is null)
  ),
  constraint purchase_orders_cancel_pair check (
    (status = 'cancelled' and cancelled_at is not null)
    or (status <> 'cancelled' and cancelled_at is null)
  )
);
create index purchase_orders_org_date_idx on public.purchase_orders(organization_id, issue_date desc);
create index purchase_orders_org_status_idx on public.purchase_orders(organization_id, status, expected_date);
create index purchase_orders_supplier_idx on public.purchase_orders(organization_id, supplier_contact_id);

create table public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  purchase_order_id uuid not null,
  position integer not null,
  description text not null,
  quantity numeric(14,3) not null,
  received_quantity numeric(14,3) not null default 0,
  unit_price_minor bigint not null,
  tax_rate numeric(6,3) not null default 0,
  line_subtotal_minor bigint not null,
  line_tax_minor bigint not null,
  line_total_minor bigint not null,
  created_at timestamptz not null default now(),
  constraint purchase_order_lines_parent_fk foreign key (purchase_order_id,organization_id)
    references public.purchase_orders(id,organization_id) on delete restrict,
  constraint purchase_order_lines_position_unique unique(purchase_order_id,position),
  constraint purchase_order_lines_id_order_unique unique(id,purchase_order_id),
  constraint purchase_order_lines_position check(position > 0),
  constraint purchase_order_lines_description check(char_length(trim(description)) between 1 and 500),
  constraint purchase_order_lines_quantity check(quantity > 0 and quantity <= 1000000 and received_quantity >= 0 and received_quantity <= quantity),
  constraint purchase_order_lines_price check(unit_price_minor between 0 and 9007199254740991 and line_subtotal_minor >= 0 and line_tax_minor >= 0 and line_total_minor = line_subtotal_minor + line_tax_minor),
  constraint purchase_order_lines_tax check(tax_rate between 0 and 100)
);
create index purchase_order_lines_parent_idx on public.purchase_order_lines(purchase_order_id,position);

create table public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  purchase_order_id uuid not null,
  receipt_number text not null,
  received_on date not null default current_date,
  received_by uuid not null references auth.users(id) on delete restrict,
  notes text,
  created_at timestamptz not null default now(),
  constraint goods_receipts_parent_fk foreign key(purchase_order_id,organization_id)
    references public.purchase_orders(id,organization_id) on delete restrict,
  constraint goods_receipts_number_unique unique(organization_id,receipt_number),
  constraint goods_receipts_notes check(notes is null or char_length(notes)<=2000)
);
create index goods_receipts_order_idx on public.goods_receipts(purchase_order_id,received_on desc);

create table public.goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  receipt_id uuid not null,
  purchase_order_id uuid not null,
  purchase_order_line_id uuid not null,
  quantity numeric(14,3) not null,
  created_at timestamptz not null default now(),
  constraint goods_receipt_lines_receipt_fk foreign key(receipt_id) references public.goods_receipts(id) on delete restrict,
  constraint goods_receipt_lines_line_fk foreign key(purchase_order_line_id,purchase_order_id)
    references public.purchase_order_lines(id,purchase_order_id) on delete restrict,
  constraint goods_receipt_lines_quantity check(quantity > 0)
);
create index goods_receipt_lines_receipt_idx on public.goods_receipt_lines(receipt_id);

create or replace function public.create_purchase_order(
  target_organization_id uuid,target_supplier_contact_id uuid,target_description text,
  target_currency varchar,target_issue_date date,target_expected_date date,target_notes text,target_lines jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor_id uuid:=auth.uid(); saved_id uuid; yr integer; seq bigint; item jsonb; pos integer:=0;
  qty numeric(14,3); price bigint; tax numeric(6,3); sub bigint; tax_minor bigint; total_sub bigint:=0; total_tax bigint:=0;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_edit_org(target_organization_id) then raise exception 'Editable organization role required' using errcode='42501'; end if;
  if target_description is null or char_length(trim(target_description)) not between 2 and 240
    or target_currency !~ '^[A-Z]{3}$' or target_issue_date is null
    or (target_expected_date is not null and target_expected_date < target_issue_date)
    or (target_notes is not null and char_length(target_notes)>5000)
    or jsonb_typeof(target_lines)<>'array' or jsonb_array_length(target_lines) not between 1 and 100 then
    raise exception 'Invalid purchase order details' using errcode='22023';
  end if;
  if not exists(select 1 from public.business_contacts c where c.id=target_supplier_contact_id
    and c.organization_id=target_organization_id and c.kind in ('supplier','both') and c.archived_at is null) then
    raise exception 'An active supplier in this organization is required' using errcode='23514';
  end if;
  yr:=extract(year from target_issue_date)::integer;
  insert into public.purchase_order_sequences(organization_id,order_year,last_issued) values(target_organization_id,yr,1)
  on conflict(organization_id,order_year) do update set last_issued=public.purchase_order_sequences.last_issued+1 returning last_issued into seq;
  insert into public.purchase_orders(organization_id,supplier_contact_id,order_number,description,currency,issue_date,expected_date,notes,created_by)
  values(target_organization_id,target_supplier_contact_id,'BC-'||yr||'-'||lpad(seq::text,5,'0'),trim(target_description),upper(target_currency),target_issue_date,target_expected_date,nullif(trim(target_notes),''),actor_id)
  returning id into saved_id;
  for item in select value from jsonb_array_elements(target_lines) loop
    pos:=pos+1;
    if coalesce(item->>'description','')='' or coalesce(item->>'quantity','') !~ '^[0-9]+(\.[0-9]{1,3})?$'
      or coalesce(item->>'unit_price_minor','') !~ '^[0-9]{1,16}$'
      or coalesce(item->>'tax_rate','') !~ '^[0-9]+(\.[0-9]{1,3})?$' then
      raise exception 'Invalid purchase order line' using errcode='22023';
    end if;
    qty:=(item->>'quantity')::numeric; price:=(item->>'unit_price_minor')::bigint; tax:=(item->>'tax_rate')::numeric;
    if qty<=0 or qty>1000000 or price<0 or price>9007199254740991 or tax<0 or tax>100
      or char_length(item->>'description')>500 then raise exception 'Purchase order line outside limits' using errcode='22023'; end if;
    sub:=round(qty*price)::bigint; tax_minor:=round(sub*tax/100)::bigint;
    insert into public.purchase_order_lines(organization_id,purchase_order_id,position,description,quantity,unit_price_minor,tax_rate,line_subtotal_minor,line_tax_minor,line_total_minor)
    values(target_organization_id,saved_id,pos,trim(item->>'description'),qty,price,tax,sub,tax_minor,sub+tax_minor);
    total_sub:=total_sub+sub; total_tax:=total_tax+tax_minor;
  end loop;
  update public.purchase_orders set subtotal_minor=total_sub,tax_minor=total_tax,total_minor=total_sub+total_tax where id=saved_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,actor_id,'procurement.order_created','purchase_order',saved_id,
    jsonb_build_object('line_count',pos,'currency',upper(target_currency)));
  return saved_id;
end;
$$;

create or replace function public.submit_purchase_order(target_organization_id uuid,target_purchase_order_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.purchase_orders%rowtype;
begin
  if auth.uid() is null or not public.can_edit_org(target_organization_id) then raise exception 'Editable organization role required' using errcode='42501'; end if;
  select * into item from public.purchase_orders where id=target_purchase_order_id and organization_id=target_organization_id for update;
  if not found or item.status<>'draft' or item.created_by<>auth.uid() or item.total_minor<=0 then raise exception 'Only the creator can submit a non-empty draft order' using errcode='23514'; end if;
  update public.purchase_orders set status='pending_approval',submitted_at=now() where id=item.id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.order_submitted','purchase_order',item.id,'{}'::jsonb);
end;
$$;

create or replace function public.approve_purchase_order(target_organization_id uuid,target_purchase_order_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.purchase_orders%rowtype;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
  select * into item from public.purchase_orders where id=target_purchase_order_id and organization_id=target_organization_id for update;
  if not found or item.status<>'pending_approval' or item.created_by=auth.uid() then raise exception 'Independent approval is required' using errcode='23514'; end if;
  update public.purchase_orders set status='approved',approved_by=auth.uid(),approved_at=now() where id=item.id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.order_approved','purchase_order',item.id,jsonb_build_object('total_minor',item.total_minor,'currency',item.currency));
end;
$$;

create or replace function public.issue_purchase_order(target_organization_id uuid,target_purchase_order_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.purchase_orders%rowtype;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
  select * into item from public.purchase_orders where id=target_purchase_order_id and organization_id=target_organization_id for update;
  if not found or item.status<>'approved' then raise exception 'Only an approved order can be issued' using errcode='23514'; end if;
  update public.purchase_orders set status='issued',issued_at=now() where id=item.id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.order_issued','purchase_order',item.id,'{}'::jsonb);
end;
$$;

create or replace function public.record_goods_receipt(
 target_organization_id uuid,target_purchase_order_id uuid,target_received_on date,target_notes text,target_lines jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.purchase_orders%rowtype; receipt_id uuid; receipt_no text; entry jsonb; line_row public.purchase_order_lines%rowtype; qty numeric(14,3); pos integer:=0; all_received boolean;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 if target_received_on is null or (target_notes is not null and char_length(target_notes)>2000)
   or jsonb_typeof(target_lines)<>'array' or jsonb_array_length(target_lines) not between 1 and 100 then raise exception 'Invalid goods receipt' using errcode='22023'; end if;
 select * into item from public.purchase_orders where id=target_purchase_order_id and organization_id=target_organization_id for update;
 if not found or item.status not in ('issued','partially_received') then raise exception 'Only an issued order can receive goods' using errcode='23514'; end if;
 insert into public.goods_receipts(organization_id,purchase_order_id,receipt_number,received_on,received_by,notes)
 values(target_organization_id,item.id,'REC-'||to_char(now(),'YYYYMMDD-HH24MISS')||'-'||substr(replace(gen_random_uuid()::text,'-',''),1,6),target_received_on,auth.uid(),nullif(trim(target_notes),''))
 returning id,receipt_number into receipt_id,receipt_no;
 for entry in select value from jsonb_array_elements(target_lines) loop
   if coalesce(entry->>'line_id','') !~ '^[0-9a-fA-F-]{36}$' or coalesce(entry->>'quantity','') !~ '^[0-9]+(\.[0-9]{1,3})?$' then raise exception 'Invalid received line' using errcode='22023'; end if;
   qty:=(entry->>'quantity')::numeric;
   if qty<=0 then raise exception 'Received quantity must be positive' using errcode='22023'; end if;
   select * into line_row from public.purchase_order_lines where id=(entry->>'line_id')::uuid and purchase_order_id=item.id for update;
   if not found or line_row.received_quantity+qty>line_row.quantity then raise exception 'Receipt exceeds the remaining ordered quantity' using errcode='23514'; end if;
   update public.purchase_order_lines set received_quantity=received_quantity+qty where id=line_row.id;
   insert into public.goods_receipt_lines(organization_id,receipt_id,purchase_order_id,purchase_order_line_id,quantity)
   values(target_organization_id,receipt_id,item.id,line_row.id,qty);
   pos:=pos+1;
 end loop;
 select bool_and(received_quantity=quantity) into all_received from public.purchase_order_lines where purchase_order_id=item.id;
 update public.purchase_orders set status=case when all_received then 'received' else 'partially_received' end where id=item.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'procurement.goods_received','goods_receipt',receipt_id,jsonb_build_object('purchase_order_id',item.id,'line_count',pos,'receipt_number',receipt_no));
 return receipt_id;
end;
$$;

alter table public.expenses add column purchase_order_id uuid;
alter table public.expenses add constraint expenses_purchase_order_fk foreign key(purchase_order_id,organization_id)
 references public.purchase_orders(id,organization_id) on delete restrict;
create index expenses_purchase_order_idx on public.expenses(purchase_order_id) where purchase_order_id is not null;

create or replace function public.link_purchase_order_expense(target_organization_id uuid,target_purchase_order_id uuid,target_expense_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare po public.purchase_orders%rowtype; exp public.expenses%rowtype; already_linked numeric;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 select * into po from public.purchase_orders where id=target_purchase_order_id and organization_id=target_organization_id for update;
 select * into exp from public.expenses where id=target_expense_id and organization_id=target_organization_id for update;
 if not found or exp.id is null then raise exception 'Expense not found' using errcode='P0002'; end if;
 if po.id is null or po.status not in ('issued','partially_received','received') then raise exception 'An issued purchase order is required' using errcode='23514'; end if;
 if exp.status<>'draft' or exp.purchase_order_id is not null or exp.supplier_contact_id<>po.supplier_contact_id or exp.currency<>po.currency then
   raise exception 'Only an unlinked draft expense for the same supplier and currency can be matched' using errcode='23514';
 end if;
 select coalesce(sum(total_minor),0) into already_linked from public.expenses where purchase_order_id=po.id and status<>'void';
 if already_linked+exp.total_minor>po.total_minor then raise exception 'Linked supplier bills exceed the purchase order value' using errcode='23514'; end if;
 update public.expenses set purchase_order_id=po.id where id=exp.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'procurement.supplier_bill_matched','expense',exp.id,jsonb_build_object('purchase_order_id',po.id,'purchase_order_number',po.order_number));
end;
$$;

create or replace function public.guard_purchase_order_update()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if old.status not in ('draft') and (
  new.supplier_contact_id is distinct from old.supplier_contact_id or new.description is distinct from old.description
  or new.currency is distinct from old.currency or new.issue_date is distinct from old.issue_date
  or new.expected_date is distinct from old.expected_date or new.subtotal_minor is distinct from old.subtotal_minor
  or new.tax_minor is distinct from old.tax_minor or new.total_minor is distinct from old.total_minor
 ) then raise exception 'Submitted purchase order terms are immutable' using errcode='23514'; end if;
 if old.status in ('received','cancelled') and new.status is distinct from old.status then raise exception 'Terminal purchase order is immutable' using errcode='23514'; end if;
 return new;
end;
$$;
create trigger purchase_orders_guard_update before update on public.purchase_orders for each row execute function public.guard_purchase_order_update();
create trigger purchase_orders_set_updated_at before update on public.purchase_orders for each row execute function public.set_updated_at();

create or replace function public.guard_goods_receipt_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin raise exception 'Goods receipt ledger is append-only' using errcode='55000'; end;
$$;
create trigger goods_receipts_immutable before update or delete on public.goods_receipts for each row execute function public.guard_goods_receipt_immutable();
create trigger goods_receipt_lines_immutable before update or delete on public.goods_receipt_lines for each row execute function public.guard_goods_receipt_immutable();

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_lines enable row level security;
alter table public.goods_receipts enable row level security;
alter table public.goods_receipt_lines enable row level security;
grant select on public.purchase_orders,public.purchase_order_lines,public.goods_receipts,public.goods_receipt_lines to authenticated;
create policy purchase_orders_select_members on public.purchase_orders for select to authenticated using(public.is_org_member(organization_id));
create policy purchase_order_lines_select_members on public.purchase_order_lines for select to authenticated using(public.is_org_member(organization_id));
create policy goods_receipts_select_members on public.goods_receipts for select to authenticated using(public.is_org_member(organization_id));
create policy goods_receipt_lines_select_members on public.goods_receipt_lines for select to authenticated using(public.is_org_member(organization_id));
revoke all on public.purchase_order_sequences,public.purchase_orders,public.purchase_order_lines,public.goods_receipts,public.goods_receipt_lines from anon,authenticated;
grant select on public.purchase_orders,public.purchase_order_lines,public.goods_receipts,public.goods_receipt_lines to authenticated;

revoke all on function public.create_purchase_order(uuid,uuid,text,varchar,date,date,text,jsonb) from public;
revoke all on function public.submit_purchase_order(uuid,uuid) from public;
revoke all on function public.approve_purchase_order(uuid,uuid) from public;
revoke all on function public.issue_purchase_order(uuid,uuid) from public;
revoke all on function public.record_goods_receipt(uuid,uuid,date,text,jsonb) from public;
revoke all on function public.link_purchase_order_expense(uuid,uuid,uuid) from public;
grant execute on function public.create_purchase_order(uuid,uuid,text,varchar,date,date,text,jsonb) to authenticated;
grant execute on function public.submit_purchase_order(uuid,uuid) to authenticated;
grant execute on function public.approve_purchase_order(uuid,uuid) to authenticated;
grant execute on function public.issue_purchase_order(uuid,uuid) to authenticated;
grant execute on function public.record_goods_receipt(uuid,uuid,date,text,jsonb) to authenticated;
grant execute on function public.link_purchase_order_expense(uuid,uuid,uuid) to authenticated;
