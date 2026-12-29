-- Enforce per-invitation quotas inside SECURITY DEFINER RPCs so direct anon RPC calls cannot bypass HTTP throttles.
alter table public.supplier_rfq_invitation_links
 add column portal_message_window_started_at timestamptz,
 add column portal_message_window_count integer not null default 0 check(portal_message_window_count>=0),
 add column portal_quote_window_started_at timestamptz,
 add column portal_quote_window_count integer not null default 0 check(portal_quote_window_count>=0),
 add column portal_upload_window_started_at timestamptz,
 add column portal_upload_window_count integer not null default 0 check(portal_upload_window_count>=0);

create or replace function public.send_supplier_rfq_message_by_invitation(target_token_hash text,target_body text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.supplier_rfq_invitation_links%rowtype; saved uuid;
begin
 if target_token_hash !~ '^[0-9a-f]{64}$' or target_body is null or char_length(trim(target_body)) not between 1 and 5000 then
  raise exception 'Invalid message' using errcode='22023';
 end if;
 select * into l from public.supplier_rfq_invitation_links where token_hash=target_token_hash and revoked_at is null and expires_at>now() for update;
 if not found then raise exception 'Invitation expired' using errcode='42501'; end if;
 if not exists(select 1 from public.supplier_rfqs r where r.id=l.rfq_id and r.organization_id=l.organization_id and r.status='open') then
  raise exception 'RFQ is closed' using errcode='23514';
 end if;
 if l.portal_message_window_started_at is null or l.portal_message_window_started_at<=now()-interval '1 hour' then
  update public.supplier_rfq_invitation_links set portal_message_window_started_at=now(),portal_message_window_count=1 where id=l.id;
 elsif l.portal_message_window_count>=10 then
  raise exception 'Supplier portal message rate limit exceeded' using errcode='P0001';
 else
  update public.supplier_rfq_invitation_links set portal_message_window_count=portal_message_window_count+1 where id=l.id;
 end if;
 insert into public.supplier_rfq_messages(organization_id,rfq_id,supplier_contact_id,sender_kind,body)
 values(l.organization_id,l.rfq_id,l.supplier_contact_id,'supplier',trim(target_body)) returning id into saved;
 return saved;
end;
$$;
revoke all on function public.send_supplier_rfq_message_by_invitation(text,text) from public,authenticated;
grant execute on function public.send_supplier_rfq_message_by_invitation(text,text) to anon;

create or replace function public.submit_supplier_rfq_quote_revision_by_invitation(
 target_token_hash text,target_quote_reference text,target_delivery_days integer,target_valid_until date,target_notes text,target_lines jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.supplier_rfq_invitation_links%rowtype; r public.supplier_rfqs%rowtype;
 original public.supplier_rfq_quotes%rowtype; entry jsonb; line_row public.supplier_rfq_lines%rowtype;
 seen uuid[]:=array[]::uuid[]; pos integer:=0; qty numeric; price bigint; tax numeric; sub numeric; tax_amt numeric;
 subtotal numeric:=0; tax_total numeric:=0; saved uuid; rev integer; normalised jsonb:='[]'::jsonb;
begin
 if target_token_hash !~ '^[0-9a-f]{64}$' or jsonb_typeof(target_lines)<>'array' or jsonb_array_length(target_lines) not between 1 and 100 then
 raise exception 'Invalid revision' using errcode='22023'; end if;
 select * into l from public.supplier_rfq_invitation_links where token_hash=target_token_hash and revoked_at is null and expires_at>now() for update;
 if not found then raise exception 'Invitation expired' using errcode='42501'; end if;
 select * into r from public.supplier_rfqs where id=l.rfq_id and organization_id=l.organization_id and status='open' for update;
 if not found then raise exception 'RFQ closed' using errcode='23514'; end if;
 select * into original from public.supplier_rfq_quotes where rfq_id=r.id and supplier_contact_id=l.supplier_contact_id for update;
 if not found then raise exception 'Initial offer required' using errcode='23514'; end if;
 if original.status<>'submitted' then raise exception 'Offer can no longer be revised' using errcode='23514'; end if;
 if (target_quote_reference is not null and char_length(target_quote_reference)>100) or (target_delivery_days is not null and target_delivery_days not between 0 and 3650)
 or (target_valid_until is not null and target_valid_until<current_date) or (target_notes is not null and char_length(target_notes)>3000) then
 raise exception 'Invalid revision details' using errcode='22023'; end if;
 if l.portal_quote_window_started_at is null or l.portal_quote_window_started_at<=now()-interval '24 hours' then
  update public.supplier_rfq_invitation_links set portal_quote_window_started_at=now(),portal_quote_window_count=1 where id=l.id;
 elsif l.portal_quote_window_count>=5 then
  raise exception 'Supplier portal quote revision rate limit exceeded' using errcode='P0001';
 else
  update public.supplier_rfq_invitation_links set portal_quote_window_count=portal_quote_window_count+1 where id=l.id;
 end if;

 for entry in select value from jsonb_array_elements(target_lines) loop
  pos:=pos+1;
  if coalesce(entry->>'rfq_line_id','') !~ '^[0-9a-fA-F-]{36}$' or coalesce(entry->>'unit_price_minor','') !~ '^[0-9]{1,16}$'
   or coalesce(entry->>'tax_rate','') !~ '^[0-9]+(\.[0-9]{1,3})?$' then raise exception 'Invalid revision line' using errcode='22023'; end if;
  select * into line_row from public.supplier_rfq_lines where id=(entry->>'rfq_line_id')::uuid and rfq_id=r.id;
  if not found or line_row.id=any(seen) then raise exception 'Unknown or duplicate line' using errcode='23514'; end if;
  seen:=array_append(seen,line_row.id); qty:=line_row.quantity; price:=(entry->>'unit_price_minor')::bigint; tax:=(entry->>'tax_rate')::numeric;
  if price>9007199254740991 or tax<0 or tax>100 then raise exception 'Invalid price or tax' using errcode='22023'; end if;
  sub:=round(qty*price); tax_amt:=round(sub*tax/100); subtotal:=subtotal+sub; tax_total:=tax_total+tax_amt;
  normalised:=normalised||jsonb_build_array(jsonb_build_object('rfq_line_id',line_row.id,'description',line_row.description,'quantity',qty,'unit_price_minor',price,'tax_rate',tax));
 end loop;
 if pos<>(select count(*) from public.supplier_rfq_lines where rfq_id=r.id) or subtotal+tax_total<=0 or subtotal+tax_total>9007199254740991 then
 raise exception 'Every line must be priced and total must be positive' using errcode='23514'; end if;
 select coalesce(max(revision_number),0)+1 into rev from public.supplier_rfq_quote_revisions where original_quote_id=original.id;
 update public.supplier_rfq_quote_revisions set status='superseded' where original_quote_id=original.id and status='pending';
 insert into public.supplier_rfq_quote_revisions(organization_id,rfq_id,supplier_contact_id,original_quote_id,revision_number,quote_reference,delivery_days,valid_until,notes,lines,subtotal_minor,tax_minor,total_minor)
 values(l.organization_id,r.id,l.supplier_contact_id,original.id,rev,nullif(trim(target_quote_reference),''),target_delivery_days,target_valid_until,nullif(trim(target_notes),''),normalised,subtotal::bigint,tax_total::bigint,(subtotal+tax_total)::bigint)
 returning id into saved;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(l.organization_id,l.created_by,'procurement.rfq_quote_revision_submitted','supplier_rfq_quote',original.id,jsonb_build_object('revision_id',saved,'revision_number',rev,'total_minor',subtotal+tax_total));
 return saved;
end;
$$;
revoke all on function public.submit_supplier_rfq_quote_revision_by_invitation(text,text,integer,date,text,jsonb) from public,authenticated;
grant execute on function public.submit_supplier_rfq_quote_revision_by_invitation(text,text,integer,date,text,jsonb) to anon;
revoke all on function public.submit_supplier_rfq_quote_revision_by_invitation(text,text,integer,date,text,jsonb) from public,authenticated;
grant execute on function public.submit_supplier_rfq_quote_revision_by_invitation(text,text,integer,date,text,jsonb) to anon;

create or replace function public.create_supplier_rfq_attachment_ticket(target_token_hash text,target_name text,target_mime text,target_size bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.supplier_rfq_invitation_links%rowtype; ticket uuid; path text;
begin
 if target_token_hash !~ '^[0-9a-f]{64}$' or char_length(target_name) not between 1 and 180
 or target_mime not in ('application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
 or target_size not between 1 and 20971520 then raise exception 'Invalid attachment' using errcode='22023'; end if;
 select * into l from public.supplier_rfq_invitation_links where token_hash=target_token_hash and revoked_at is null and expires_at>now() for update;
 if not found then raise exception 'Invitation expired' using errcode='42501'; end if;
 if l.portal_upload_window_started_at is null or l.portal_upload_window_started_at<=now()-interval '1 hour' then
  update public.supplier_rfq_invitation_links set portal_upload_window_started_at=now(),portal_upload_window_count=1 where id=l.id;
 elsif l.portal_upload_window_count>=10 then
  raise exception 'Supplier portal attachment rate limit exceeded' using errcode='P0001';
 else
  update public.supplier_rfq_invitation_links set portal_upload_window_count=portal_upload_window_count+1 where id=l.id;
 end if;
 insert into public.supplier_rfq_attachment_upload_tickets(organization_id,rfq_id,supplier_contact_id,invitation_link_id,object_path,original_name,mime_type,byte_size,expires_at)
 values(l.organization_id,l.rfq_id,l.supplier_contact_id,l.id,'supplier-rfq/'||gen_random_uuid()::text||'/'||gen_random_uuid()::text,target_name,target_mime,target_size,now()+interval '15 minutes')
 returning id,object_path into ticket,path;
 return jsonb_build_object('ticket_id',ticket,'object_path',path,'bucket','pactora-private-documents');
end;
$$;
revoke all on function public.create_supplier_rfq_attachment_ticket(text,text,text,bigint) from public,authenticated;
grant execute on function public.create_supplier_rfq_attachment_ticket(text,text,text,bigint) to anon;
