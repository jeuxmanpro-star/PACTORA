-- Correct supplier RFQ validation and immutable quote transitions.
alter table public.supplier_rfqs drop constraint if exists supplier_rfqs_deadline;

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

drop trigger if exists supplier_rfq_quote_lines_immutable on public.supplier_rfq_quote_lines;
create or replace function public.guard_supplier_rfq_quote_line_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 raise exception 'Supplier offer line history is append-only' using errcode='55000';
end;
$$;
create trigger supplier_rfq_quote_lines_immutable
before update or delete on public.supplier_rfq_quote_lines
for each row execute function public.guard_supplier_rfq_quote_line_immutable();

revoke all on function public.create_supplier_rfq(uuid,text,text,character varying,date,uuid[],jsonb) from public, anon;
grant execute on function public.create_supplier_rfq(uuid,text,text,character varying,date,uuid[],jsonb) to authenticated;
revoke all on function public.record_supplier_rfq_quote(uuid,uuid,uuid,text,integer,date,text,jsonb) from public, anon;
grant execute on function public.record_supplier_rfq_quote(uuid,uuid,uuid,text,integer,date,text,jsonb) to authenticated;
revoke all on function public.guard_supplier_rfq_immutable() from public, anon, authenticated;
revoke all on function public.guard_supplier_rfq_quote_line_immutable() from public, anon, authenticated;
