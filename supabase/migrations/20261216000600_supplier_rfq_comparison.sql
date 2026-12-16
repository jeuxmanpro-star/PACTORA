-- Supplier RFQs: controlled multi-supplier requests, comparable offers and award-to-order.
create table public.supplier_rfqs (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 rfq_number text not null,
 title text not null,
 description text,
 currency varchar(3) not null,
 status text not null default 'draft',
 response_deadline date,
 created_by uuid not null references auth.users(id) on delete restrict,
 issued_at timestamptz,
 awarded_quote_id uuid,
 purchase_order_id uuid,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint supplier_rfqs_org_unique unique(id,organization_id),
 constraint supplier_rfqs_number_unique unique(organization_id,rfq_number),
 constraint supplier_rfqs_title check(char_length(trim(title)) between 2 and 200),
 constraint supplier_rfqs_currency check(currency ~ '^[A-Z]{3}$'),
 constraint supplier_rfqs_status check(status in ('draft','open','awarded','closed','cancelled')),
 constraint supplier_rfqs_award_pair check((status='awarded' and awarded_quote_id is not null and purchase_order_id is not null) or (status<>'awarded' and awarded_quote_id is null and purchase_order_id is null))
);
create table public.supplier_rfq_sequences (
 organization_id uuid not null references public.organizations(id) on delete restrict,
 rfq_year integer not null,
 last_issued bigint not null default 0,
 primary key(organization_id,rfq_year),
 constraint supplier_rfq_sequences_year check(rfq_year between 1900 and 9999),
 constraint supplier_rfq_sequences_counter check(last_issued>=0)
);
create table public.supplier_rfq_suppliers (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 rfq_id uuid not null,
 supplier_contact_id uuid not null,
 response_status text not null default 'invited',
 invited_at timestamptz not null default now(),
 responded_at timestamptz,
 constraint supplier_rfq_suppliers_parent foreign key(rfq_id,organization_id) references public.supplier_rfqs(id,organization_id) on delete restrict,
 constraint supplier_rfq_suppliers_supplier foreign key(supplier_contact_id,organization_id) references public.business_contacts(id,organization_id) on delete restrict,
 constraint supplier_rfq_suppliers_unique unique(rfq_id,supplier_contact_id),
 constraint supplier_rfq_suppliers_id_unique unique(id,rfq_id),
 constraint supplier_rfq_suppliers_status check(response_status in ('invited','quoted','declined'))
);
create table public.supplier_rfq_lines (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 rfq_id uuid not null,
 position integer not null,
 description text not null,
 quantity numeric(14,3) not null,
 created_at timestamptz not null default now(),
 constraint supplier_rfq_lines_parent foreign key(rfq_id,organization_id) references public.supplier_rfqs(id,organization_id) on delete restrict,
 constraint supplier_rfq_lines_position unique(rfq_id,position),
 constraint supplier_rfq_lines_id_unique unique(id,rfq_id),
 constraint supplier_rfq_lines_position_positive check(position>0),
 constraint supplier_rfq_lines_description check(char_length(trim(description)) between 1 and 500),
 constraint supplier_rfq_lines_quantity check(quantity>0 and quantity<=1000000)
);
create table public.supplier_rfq_quotes (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 rfq_id uuid not null,
 supplier_contact_id uuid not null,
 quote_reference text,
 currency varchar(3) not null,
 status text not null default 'submitted',
 delivery_days integer,
 valid_until date,
 notes text,
 subtotal_minor bigint not null,
 tax_minor bigint not null,
 total_minor bigint not null,
 submitted_by uuid not null references auth.users(id) on delete restrict,
 submitted_at timestamptz not null default now(),
 constraint supplier_rfq_quotes_parent foreign key(rfq_id,organization_id) references public.supplier_rfqs(id,organization_id) on delete restrict,
 constraint supplier_rfq_quotes_supplier foreign key(supplier_contact_id,organization_id) references public.business_contacts(id,organization_id) on delete restrict,
 constraint supplier_rfq_quotes_unique unique(rfq_id,supplier_contact_id),
 constraint supplier_rfq_quotes_id_rfq_unique unique(id,rfq_id),
 constraint supplier_rfq_quotes_status check(status in ('submitted','selected','declined')),
 constraint supplier_rfq_quotes_currency check(currency ~ '^[A-Z]{3}$'),
 constraint supplier_rfq_quotes_amounts check(subtotal_minor>=0 and tax_minor>=0 and total_minor=subtotal_minor+tax_minor and total_minor>0),
 constraint supplier_rfq_quotes_delivery check(delivery_days is null or delivery_days between 0 and 3650),
 constraint supplier_rfq_quotes_reference check(quote_reference is null or char_length(quote_reference)<=100),
 constraint supplier_rfq_quotes_notes check(notes is null or char_length(notes)<=3000)
);
create table public.supplier_rfq_quote_lines (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 rfq_id uuid not null,
 quote_id uuid not null,
 rfq_line_id uuid not null,
 description text not null,
 quantity numeric(14,3) not null,
 unit_price_minor bigint not null,
 tax_rate numeric(6,3) not null,
 line_subtotal_minor bigint not null,
 line_tax_minor bigint not null,
 line_total_minor bigint not null,
 constraint supplier_rfq_quote_lines_quote foreign key(quote_id,rfq_id) references public.supplier_rfq_quotes(id,rfq_id) on delete restrict,
 constraint supplier_rfq_quote_lines_rfq_line foreign key(rfq_line_id,rfq_id) references public.supplier_rfq_lines(id,rfq_id) on delete restrict,
 constraint supplier_rfq_quote_lines_amount check(quantity>0 and unit_price_minor>=0 and tax_rate between 0 and 100 and line_subtotal_minor>=0 and line_tax_minor>=0 and line_total_minor=line_subtotal_minor+line_tax_minor),
 constraint supplier_rfq_quote_lines_unique unique(quote_id,rfq_line_id)
);
alter table public.supplier_rfqs add constraint supplier_rfqs_awarded_quote_fk foreign key(awarded_quote_id,id) references public.supplier_rfq_quotes(id,rfq_id) on delete restrict;
alter table public.supplier_rfqs add constraint supplier_rfqs_purchase_order_fk foreign key(purchase_order_id,organization_id) references public.purchase_orders(id,organization_id) on delete restrict;
create index supplier_rfqs_org_status_idx on public.supplier_rfqs(organization_id,status,created_at desc);
create index supplier_rfq_quotes_rfq_total_idx on public.supplier_rfq_quotes(rfq_id,total_minor);
create index supplier_rfq_suppliers_supplier_idx on public.supplier_rfq_suppliers(organization_id,supplier_contact_id);

create or replace function public.create_supplier_rfq(
 target_organization_id uuid,target_title text,target_description text,target_currency varchar,
 target_deadline date,target_supplier_ids uuid[],target_lines jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); saved uuid; yr integer; seq bigint; supplier_id uuid; entry jsonb; pos integer:=0;
begin
 if actor is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 if target_title is null or char_length(trim(target_title)) not between 2 and 200 or target_currency !~ '^[A-Z]{3}$'
  or target_deadline is null or target_deadline<current_date
  or coalesce(array_length(target_supplier_ids,1),0) not between 2 and 50
  or (case when jsonb_typeof(target_lines)='array' then jsonb_array_length(target_lines) not between 1 and 100 else true end)
  or (select count(distinct x) from unnest(target_supplier_ids) x)<>array_length(target_supplier_ids,1) then
  raise exception 'Invalid supplier RFQ details' using errcode='22023';
 end if;
 if exists(select 1 from unnest(target_supplier_ids) x left join public.business_contacts c on c.id=x and c.organization_id=target_organization_id
  where c.id is null or c.kind not in ('supplier','both') or c.archived_at is not null) then
  raise exception 'All invited suppliers must be active in this organization' using errcode='23514';
 end if;
 yr:=extract(year from current_date)::integer;
 insert into public.supplier_rfq_sequences(organization_id,rfq_year,last_issued) values(target_organization_id,yr,1)
 on conflict(organization_id,rfq_year) do update set last_issued=public.supplier_rfq_sequences.last_issued+1 returning last_issued into seq;
 insert into public.supplier_rfqs(organization_id,rfq_number,title,description,currency,response_deadline,created_by)
 values(target_organization_id,'RFQ-'||yr||'-'||lpad(seq::text,5,'0'),trim(target_title),nullif(trim(target_description),''),upper(target_currency),target_deadline,actor)
 returning id into saved;
 foreach supplier_id in array target_supplier_ids loop
  insert into public.supplier_rfq_suppliers(organization_id,rfq_id,supplier_contact_id) values(target_organization_id,saved,supplier_id);
 end loop;
 for entry in select value from jsonb_array_elements(target_lines) loop
  pos:=pos+1;
  if coalesce(entry->>'description','')='' or coalesce(entry->>'quantity','') !~ '^[0-9]+(\.[0-9]{1,3})?$' then raise exception 'Invalid RFQ line' using errcode='22023'; end if;
  if (entry->>'quantity')::numeric<=0 or (entry->>'quantity')::numeric>1000000 or char_length(entry->>'description')>500 then raise exception 'RFQ line outside limits' using errcode='22023'; end if;
  insert into public.supplier_rfq_lines(organization_id,rfq_id,position,description,quantity)
  values(target_organization_id,saved,pos,trim(entry->>'description'),(entry->>'quantity')::numeric);
 end loop;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,actor,'procurement.rfq_created','supplier_rfq',saved,jsonb_build_object('supplier_count',array_length(target_supplier_ids,1),'line_count',pos));
 return saved;
end;
$$;

create or replace function public.issue_supplier_rfq(target_organization_id uuid,target_rfq_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.supplier_rfqs%rowtype;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 select * into item from public.supplier_rfqs where id=target_rfq_id and organization_id=target_organization_id for update;
 if not found or item.status<>'draft' then raise exception 'Only a draft RFQ can be issued' using errcode='23514'; end if;
 update public.supplier_rfqs set status='open',issued_at=now() where id=item.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'procurement.rfq_issued','supplier_rfq',item.id,'{}'::jsonb);
end;
$$;

create or replace function public.record_supplier_rfq_quote(
 target_organization_id uuid,target_rfq_id uuid,target_supplier_contact_id uuid,target_quote_reference text,
 target_delivery_days integer,target_valid_until date,target_notes text,target_lines jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 rfq public.supplier_rfqs%rowtype;
 entry jsonb;
 rfq_line public.supplier_rfq_lines%rowtype;
 saved uuid;
 qty numeric(14,3);
 price bigint;
 tax numeric(6,3);
 sub numeric;
 tax_amt numeric;
 subtotal numeric:=0;
 tax_total numeric:=0;
 pos integer:=0;
 prepared_lines jsonb:='[]'::jsonb;
 seen_line_ids uuid[]:=array[]::uuid[];
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then
  raise exception 'Manager role required' using errcode='42501';
 end if;
 select * into rfq from public.supplier_rfqs
 where id=target_rfq_id and organization_id=target_organization_id for update;
 if not found or rfq.status<>'open' or (rfq.response_deadline is not null and rfq.response_deadline<current_date) then
  raise exception 'RFQ is not open for offers' using errcode='23514';
 end if;
 if not exists(select 1 from public.supplier_rfq_suppliers s
  where s.rfq_id=rfq.id and s.supplier_contact_id=target_supplier_contact_id) then
  raise exception 'Supplier was not invited to this RFQ' using errcode='23514';
 end if;
 if (target_quote_reference is not null and char_length(target_quote_reference)>100)
  or (target_delivery_days is not null and target_delivery_days not between 0 and 3650)
  or (target_valid_until is not null and target_valid_until<current_date)
  or (target_notes is not null and char_length(target_notes)>3000)
  or (case when jsonb_typeof(target_lines)='array' then jsonb_array_length(target_lines) not between 1 and 100 else true end) then
  raise exception 'Invalid supplier offer' using errcode='22023';
 end if;
 if exists(select 1 from public.supplier_rfq_quotes
  where rfq_id=rfq.id and supplier_contact_id=target_supplier_contact_id) then
  raise exception 'Supplier offer already recorded' using errcode='23505';
 end if;

 -- Validate and calculate every line before inserting the parent quote. This avoids
 -- placeholder totals violating the positive-total constraint or immutable-term guard.
 for entry in select value from jsonb_array_elements(target_lines) loop
  pos:=pos+1;
  if coalesce(entry->>'rfq_line_id','') !~ '^[0-9a-fA-F-]{36}$'
   or coalesce(entry->>'unit_price_minor','') !~ '^[0-9]{1,16}$'
   or coalesce(entry->>'tax_rate','') !~ '^[0-9]+(\.[0-9]{1,3})?$' then
   raise exception 'Invalid supplier offer line' using errcode='22023';
  end if;
  select * into rfq_line from public.supplier_rfq_lines
  where id=(entry->>'rfq_line_id')::uuid and rfq_id=rfq.id;
  if not found or rfq_line.id=any(seen_line_ids) then
   raise exception 'Unknown or duplicate RFQ line' using errcode='23514';
  end if;
  seen_line_ids:=array_append(seen_line_ids,rfq_line.id);
  qty:=rfq_line.quantity;
  price:=(entry->>'unit_price_minor')::bigint;
  tax:=(entry->>'tax_rate')::numeric;
  if price>9007199254740991 or tax<0 or tax>100 then
   raise exception 'Offer price outside limits' using errcode='22023';
  end if;
  sub:=round(qty*price);
  tax_amt:=round(sub*tax/100);
  subtotal:=subtotal+sub;
  tax_total:=tax_total+tax_amt;
  if subtotal+tax_total>9007199254740991 then
   raise exception 'Offer total exceeds the supported monetary precision' using errcode='22003';
  end if;
  prepared_lines:=prepared_lines||jsonb_build_array(jsonb_build_object(
   'rfq_line_id',rfq_line.id,'description',rfq_line.description,'quantity',qty,
   'unit_price_minor',price,'tax_rate',tax,'line_subtotal_minor',sub,
   'line_tax_minor',tax_amt,'line_total_minor',sub+tax_amt
  ));
 end loop;
 if pos<>(select count(*) from public.supplier_rfq_lines where rfq_id=rfq.id) then
  raise exception 'Every requested line must be priced exactly once' using errcode='23514';
 end if;
 if subtotal+tax_total<=0 then
  raise exception 'Supplier offer total must be greater than zero' using errcode='23514';
 end if;

 insert into public.supplier_rfq_quotes(
  organization_id,rfq_id,supplier_contact_id,quote_reference,currency,delivery_days,
  valid_until,notes,subtotal_minor,tax_minor,total_minor,submitted_by
 ) values(
  target_organization_id,rfq.id,target_supplier_contact_id,nullif(trim(target_quote_reference),''),
  rfq.currency,target_delivery_days,target_valid_until,nullif(trim(target_notes),''),
  subtotal::bigint,tax_total::bigint,(subtotal+tax_total)::bigint,auth.uid()
 ) returning id into saved;

 for entry in select value from jsonb_array_elements(prepared_lines) loop
  insert into public.supplier_rfq_quote_lines(
   organization_id,rfq_id,quote_id,rfq_line_id,description,quantity,unit_price_minor,
   tax_rate,line_subtotal_minor,line_tax_minor,line_total_minor
  ) values(
   target_organization_id,rfq.id,saved,(entry->>'rfq_line_id')::uuid,
   entry->>'description',(entry->>'quantity')::numeric,
   (entry->>'unit_price_minor')::bigint,(entry->>'tax_rate')::numeric,
   (entry->>'line_subtotal_minor')::bigint,(entry->>'line_tax_minor')::bigint,
   (entry->>'line_total_minor')::bigint
  );
 end loop;
 update public.supplier_rfq_suppliers
 set response_status='quoted',responded_at=now()
 where rfq_id=rfq.id and supplier_contact_id=target_supplier_contact_id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'procurement.rfq_quote_recorded','supplier_rfq_quote',saved,
  jsonb_build_object('rfq_id',rfq.id,'total_minor',subtotal+tax_total));
 return saved;
end;
$$;

create or replace function public.award_supplier_rfq_quote(target_organization_id uuid,target_rfq_id uuid,target_quote_id uuid,target_issue_date date,target_expected_date date,target_notes text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare rfq public.supplier_rfqs%rowtype; offer public.supplier_rfq_quotes%rowtype; lines jsonb; po_id uuid;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 select * into rfq from public.supplier_rfqs where id=target_rfq_id and organization_id=target_organization_id for update;
 if not found or rfq.status<>'open' then raise exception 'Only an open RFQ can be awarded' using errcode='23514'; end if;
 select * into offer from public.supplier_rfq_quotes where id=target_quote_id and rfq_id=rfq.id and organization_id=target_organization_id for update;
 if not found or offer.status<>'submitted' or (offer.valid_until is not null and offer.valid_until<current_date) then raise exception 'Selected offer is unavailable or expired' using errcode='23514'; end if;
 if target_issue_date is null or (target_expected_date is not null and target_expected_date<target_issue_date) or (target_notes is not null and char_length(target_notes)>5000) then raise exception 'Invalid purchase order dates or notes' using errcode='22023'; end if;
 select jsonb_agg(jsonb_build_object('description',l.description,'quantity',l.quantity,'unit_price_minor',l.unit_price_minor,'tax_rate',l.tax_rate) order by r.position)
 into lines from public.supplier_rfq_quote_lines l join public.supplier_rfq_lines r on r.id=l.rfq_line_id where l.quote_id=offer.id;
 po_id:=public.create_purchase_order(target_organization_id,offer.supplier_contact_id,rfq.title,rfq.currency,target_issue_date,target_expected_date,target_notes,lines);
 update public.supplier_rfq_quotes set status=case when id=offer.id then 'selected' else 'declined' end where rfq_id=rfq.id;
 update public.supplier_rfqs set status='awarded',awarded_quote_id=offer.id,purchase_order_id=po_id where id=rfq.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'procurement.rfq_awarded','supplier_rfq',rfq.id,jsonb_build_object('quote_id',offer.id,'purchase_order_id',po_id,'supplier_contact_id',offer.supplier_contact_id));
 return po_id;
end;
$$;

create or replace function public.guard_supplier_rfq_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if old.status<>'submitted' or new.status not in ('selected','declined') then
  raise exception 'Supplier offer is immutable outside its single award transition' using errcode='55000';
 end if;
 if new.organization_id is distinct from old.organization_id
  or new.rfq_id is distinct from old.rfq_id
  or new.supplier_contact_id is distinct from old.supplier_contact_id
  or new.quote_reference is distinct from old.quote_reference
  or new.currency is distinct from old.currency
  or new.delivery_days is distinct from old.delivery_days
  or new.valid_until is distinct from old.valid_until
  or new.notes is distinct from old.notes
  or new.subtotal_minor is distinct from old.subtotal_minor
  or new.tax_minor is distinct from old.tax_minor
  or new.total_minor is distinct from old.total_minor
  or new.submitted_by is distinct from old.submitted_by
  or new.submitted_at is distinct from old.submitted_at then
  raise exception 'Supplier offer terms are immutable' using errcode='55000';
 end if;
 return new;
end;
$$;
create trigger supplier_rfq_quotes_guard_update before update on public.supplier_rfq_quotes for each row execute function public.guard_supplier_rfq_immutable();

create or replace function public.guard_supplier_rfq_quote_line_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 raise exception 'Supplier offer line history is append-only' using errcode='55000';
end;
$$;
create trigger supplier_rfq_quote_lines_immutable before update or delete on public.supplier_rfq_quote_lines for each row execute function public.guard_supplier_rfq_quote_line_immutable();

alter table public.supplier_rfqs enable row level security;
alter table public.supplier_rfq_suppliers enable row level security;
alter table public.supplier_rfq_lines enable row level security;
alter table public.supplier_rfq_quotes enable row level security;
alter table public.supplier_rfq_quote_lines enable row level security;
grant select on public.supplier_rfqs,public.supplier_rfq_suppliers,public.supplier_rfq_lines,public.supplier_rfq_quotes,public.supplier_rfq_quote_lines to authenticated;
create policy supplier_rfqs_select_members on public.supplier_rfqs for select to authenticated using(public.is_org_member(organization_id));
create policy supplier_rfq_suppliers_select_members on public.supplier_rfq_suppliers for select to authenticated using(public.is_org_member(organization_id));
create policy supplier_rfq_lines_select_members on public.supplier_rfq_lines for select to authenticated using(public.is_org_member(organization_id));
create policy supplier_rfq_quotes_select_members on public.supplier_rfq_quotes for select to authenticated using(public.is_org_member(organization_id));
create policy supplier_rfq_quote_lines_select_members on public.supplier_rfq_quote_lines for select to authenticated using(public.is_org_member(organization_id));
revoke all on public.supplier_rfq_sequences,public.supplier_rfqs,public.supplier_rfq_suppliers,public.supplier_rfq_lines,public.supplier_rfq_quotes,public.supplier_rfq_quote_lines from anon,authenticated;
grant select on public.supplier_rfqs,public.supplier_rfq_suppliers,public.supplier_rfq_lines,public.supplier_rfq_quotes,public.supplier_rfq_quote_lines to authenticated;

revoke all on function public.create_supplier_rfq(uuid,text,text,varchar,date,uuid[],jsonb) from public;
revoke all on function public.issue_supplier_rfq(uuid,uuid) from public;
revoke all on function public.record_supplier_rfq_quote(uuid,uuid,uuid,text,integer,date,text,jsonb) from public;
revoke all on function public.award_supplier_rfq_quote(uuid,uuid,uuid,date,date,text) from public;
grant execute on function public.create_supplier_rfq(uuid,text,text,varchar,date,uuid[],jsonb) to authenticated;
grant execute on function public.issue_supplier_rfq(uuid,uuid) to authenticated;
grant execute on function public.record_supplier_rfq_quote(uuid,uuid,uuid,text,integer,date,text,jsonb) to authenticated;
grant execute on function public.award_supplier_rfq_quote(uuid,uuid,uuid,date,date,text) to authenticated;
