-- Keep a valid supplier access link active for post-submission collaboration and revisions.
create or replace function public.submit_supplier_rfq_quote_by_invitation(
 target_token_hash text,target_quote_reference text,target_delivery_days integer,
 target_valid_until date,target_notes text,target_lines jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 link_row public.supplier_rfq_invitation_links%rowtype;
 rfq public.supplier_rfqs%rowtype;
 rfq_line public.supplier_rfq_lines%rowtype;
 entry jsonb; quote_id uuid; pos integer:=0;
 seen_ids uuid[]:=array[]::uuid[];
 qty numeric(14,3); price bigint; tax numeric(6,3);
 sub numeric; tax_amt numeric; subtotal numeric:=0; tax_total numeric:=0;
begin
 if target_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid invitation' using errcode='42501'; end if;
 select * into link_row from public.supplier_rfq_invitation_links l
 where l.token_hash=target_token_hash and l.revoked_at is null and l.expires_at>now()
 for update;
 if not found then raise exception 'Invitation expired or revoked' using errcode='42501'; end if;
 select * into rfq from public.supplier_rfqs r
 where r.id=link_row.rfq_id and r.organization_id=link_row.organization_id
  and r.status='open' and (r.response_deadline is null or r.response_deadline>=current_date)
 for update;
 if not found then raise exception 'RFQ is closed' using errcode='23514'; end if;
 if exists(select 1 from public.supplier_rfq_quotes q
  where q.rfq_id=rfq.id and q.supplier_contact_id=link_row.supplier_contact_id) then
  raise exception 'An offer has already been submitted' using errcode='23505';
 end if;
 if (target_quote_reference is not null and char_length(target_quote_reference)>100)
  or (target_delivery_days is not null and target_delivery_days not between 0 and 3650)
  or (target_valid_until is not null and target_valid_until<current_date)
  or (target_notes is not null and char_length(target_notes)>3000)
  or jsonb_typeof(target_lines)<>'array' or jsonb_array_length(target_lines) not between 1 and 100 then
  raise exception 'Invalid offer details' using errcode='22023';
 end if;
 for entry in select value from jsonb_array_elements(target_lines) loop
  pos:=pos+1;
  if coalesce(entry->>'rfq_line_id','') !~ '^[0-9a-fA-F-]{36}$'
   or coalesce(entry->>'unit_price_minor','') !~ '^[0-9]{1,16}$'
   or coalesce(entry->>'tax_rate','') !~ '^[0-9]+(\.[0-9]{1,3})?$' then
   raise exception 'Invalid offer line' using errcode='22023';
  end if;
  select * into rfq_line from public.supplier_rfq_lines
  where id=(entry->>'rfq_line_id')::uuid and rfq_id=rfq.id;
  if not found or rfq_line.id=any(seen_ids) then raise exception 'Unknown or duplicate RFQ line' using errcode='23514'; end if;
  seen_ids:=array_append(seen_ids,rfq_line.id);
  qty:=rfq_line.quantity; price:=(entry->>'unit_price_minor')::bigint; tax:=(entry->>'tax_rate')::numeric;
  if price>9007199254740991 or tax<0 or tax>100 then raise exception 'Offer line outside limits' using errcode='22023'; end if;
  sub:=round(qty*price); tax_amt:=round(sub*tax/100);
  subtotal:=subtotal+sub; tax_total:=tax_total+tax_amt;
  if subtotal+tax_total>9007199254740991 then raise exception 'Offer total exceeds supported precision' using errcode='22003'; end if;
 end loop;
 if pos<>(select count(*) from public.supplier_rfq_lines where rfq_id=rfq.id) or subtotal+tax_total<=0 then
  raise exception 'Every requested line must be priced and the total must be positive' using errcode='23514';
 end if;
 insert into public.supplier_rfq_quotes(
  organization_id,rfq_id,supplier_contact_id,quote_reference,currency,delivery_days,
  valid_until,notes,subtotal_minor,tax_minor,total_minor,submitted_by
 ) values(
  link_row.organization_id,rfq.id,link_row.supplier_contact_id,
  nullif(trim(target_quote_reference),''),rfq.currency,target_delivery_days,
  target_valid_until,nullif(trim(target_notes),''),subtotal::bigint,tax_total::bigint,
  (subtotal+tax_total)::bigint,link_row.created_by
 ) returning id into quote_id;
 for entry in select value from jsonb_array_elements(target_lines) loop
  select * into rfq_line from public.supplier_rfq_lines
  where id=(entry->>'rfq_line_id')::uuid and rfq_id=rfq.id;
  qty:=rfq_line.quantity; price:=(entry->>'unit_price_minor')::bigint; tax:=(entry->>'tax_rate')::numeric;
  sub:=round(qty*price); tax_amt:=round(sub*tax/100);
  insert into public.supplier_rfq_quote_lines(
   organization_id,rfq_id,quote_id,rfq_line_id,description,quantity,unit_price_minor,
   tax_rate,line_subtotal_minor,line_tax_minor,line_total_minor
  ) values(link_row.organization_id,rfq.id,quote_id,rfq_line.id,rfq_line.description,
   qty,price,tax,sub::bigint,tax_amt::bigint,(sub+tax_amt)::bigint);
 end loop;
 update public.supplier_rfq_suppliers set response_status='quoted',responded_at=now()
 where rfq_id=rfq.id and supplier_contact_id=link_row.supplier_contact_id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(link_row.organization_id,link_row.created_by,'procurement.rfq_quote_submitted_by_supplier','supplier_rfq_quote',quote_id,
  jsonb_build_object('rfq_id',rfq.id,'supplier_contact_id',link_row.supplier_contact_id,'total_minor',subtotal+tax_total));
 return quote_id;
end;
$$;
