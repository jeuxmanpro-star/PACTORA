-- Supplier RFQ external portal: revocable per-supplier capabilities and public offer submission.
alter table public.supplier_rfq_quotes
  alter column submitted_by drop not null,
  add column submission_channel text not null default 'staff'
    constraint supplier_rfq_quotes_submission_channel check(submission_channel in ('staff','supplier_portal'));

alter table public.supplier_rfq_quotes
  add constraint supplier_rfq_quotes_submission_actor
  check ((submission_channel='staff' and submitted_by is not null)
      or (submission_channel='supplier_portal' and submitted_by is null));

create or replace function public.guard_supplier_rfq_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $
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
  or new.submitted_at is distinct from old.submitted_at
  or new.submission_channel is distinct from old.submission_channel then
  raise exception 'Supplier offer terms are immutable' using errcode='55000';
 end if;
 return new;
end;
$;

create table public.supplier_rfq_portal_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  rfq_id uuid not null,
  supplier_contact_id uuid not null,
  token_hash char(64) not null unique,
  expires_at timestamptz not null,
  max_accesses integer not null default 50,
  access_count integer not null default 0,
  last_accessed_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint supplier_rfq_portal_rfq_fk foreign key(rfq_id,organization_id)
    references public.supplier_rfqs(id,organization_id) on delete restrict,
  constraint supplier_rfq_portal_supplier_fk foreign key(supplier_contact_id,organization_id)
    references public.business_contacts(id,organization_id) on delete restrict,
  constraint supplier_rfq_portal_invitation_fk foreign key(rfq_id,supplier_contact_id)
    references public.supplier_rfq_suppliers(rfq_id,supplier_contact_id) on delete restrict,
  constraint supplier_rfq_portal_token_hash check(token_hash ~ '^[0-9a-f]{64}$'),
  constraint supplier_rfq_portal_expiry check(expires_at>created_at and expires_at<=created_at+interval '30 days'),
  constraint supplier_rfq_portal_access check(max_accesses between 1 and 200 and access_count between 0 and max_accesses)
);
create index supplier_rfq_portal_active_idx
  on public.supplier_rfq_portal_tokens(rfq_id,supplier_contact_id,expires_at desc)
  where revoked_at is null;

alter table public.supplier_rfq_portal_tokens enable row level security;
revoke all on public.supplier_rfq_portal_tokens from public,anon,authenticated,service_role;

create or replace function public.create_supplier_rfq_portal_links(
  target_organization_id uuid,target_rfq_id uuid,target_valid_days integer default 14
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare rfq public.supplier_rfqs%rowtype; invited record; raw_token text; issued jsonb:='[]'::jsonb; now_at timestamptz:=now();
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then
  raise exception 'Manager role required' using errcode='42501';
 end if;
 if target_valid_days is null or target_valid_days not between 1 and 30 then
  raise exception 'Validity must be between 1 and 30 days' using errcode='22023';
 end if;
 select * into rfq from public.supplier_rfqs
 where id=target_rfq_id and organization_id=target_organization_id for update;
 if not found or rfq.status<>'open' or (rfq.response_deadline is not null and rfq.response_deadline<current_date) then
  raise exception 'Only an open RFQ can receive supplier links' using errcode='23514';
 end if;
 for invited in
  select s.supplier_contact_id,c.display_name
  from public.supplier_rfq_suppliers s
  join public.business_contacts c on c.id=s.supplier_contact_id and c.organization_id=s.organization_id
  where s.rfq_id=rfq.id and s.organization_id=target_organization_id
  order by c.display_name
 loop
  if exists(select 1 from public.supplier_rfq_quotes q where q.rfq_id=rfq.id and q.supplier_contact_id=invited.supplier_contact_id) then
   update public.supplier_rfq_portal_tokens set revoked_at=now_at
    where rfq_id=rfq.id and supplier_contact_id=invited.supplier_contact_id and revoked_at is null;
   continue;
  end if;
  update public.supplier_rfq_portal_tokens set revoked_at=now_at
   where rfq_id=rfq.id and supplier_contact_id=invited.supplier_contact_id and revoked_at is null;
  update public.supplier_rfq_suppliers set invited_at=now_at,response_status='invited',responded_at=null
   where rfq_id=rfq.id and supplier_contact_id=invited.supplier_contact_id;
  raw_token:=encode(public.gen_random_bytes(32),'hex');
  insert into public.supplier_rfq_portal_tokens(
   organization_id,rfq_id,supplier_contact_id,token_hash,expires_at,max_accesses,created_by
  ) values(
   target_organization_id,rfq.id,invited.supplier_contact_id,
   encode(public.digest(raw_token,'sha256'),'hex'),now_at+make_interval(days=>target_valid_days),50,auth.uid()
  );
  issued:=issued||jsonb_build_array(jsonb_build_object(
   'supplier_contact_id',invited.supplier_contact_id,'supplier_name',invited.display_name,'token',raw_token
  ));
 end loop;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'procurement.rfq_portal_links_created','supplier_rfq',rfq.id,
  jsonb_build_object('link_count',jsonb_array_length(issued),'valid_days',target_valid_days));
 return issued;
end;
$$;

create or replace function public.revoke_supplier_rfq_portal_links(
 target_organization_id uuid,target_rfq_id uuid
) returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare changed integer;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then
  raise exception 'Manager role required' using errcode='42501';
 end if;
 update public.supplier_rfq_portal_tokens set revoked_at=now()
 where organization_id=target_organization_id and rfq_id=target_rfq_id and revoked_at is null;
 get diagnostics changed=row_count;
 if changed>0 then
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.rfq_portal_links_revoked','supplier_rfq',target_rfq_id,
   jsonb_build_object('revoked_links',changed));
 end if;
 return changed;
end;
$$;

create or replace function public.resolve_supplier_rfq_portal(target_token_hash text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare token_row public.supplier_rfq_portal_tokens%rowtype; rfq public.supplier_rfqs%rowtype;
 org_name text; supplier_name text; line_data jsonb; existing_quote public.supplier_rfq_quotes%rowtype;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' or target_token_hash !~ '^[0-9a-f]{64}
  raise exception 'Service role required' using errcode='42501';
 end if;
 select * into token_row from public.supplier_rfq_portal_tokens
 where token_hash=target_token_hash for update;
 if not found or token_row.revoked_at is not null or token_row.expires_at<=now()
  then
  raise exception 'Supplier RFQ link is invalid or expired' using errcode='42501';
 end if;
 select * into rfq from public.supplier_rfqs where id=token_row.rfq_id and organization_id=token_row.organization_id;
 if not found or rfq.status<>'open' or (rfq.response_deadline is not null and rfq.response_deadline<current_date) then
  raise exception 'Supplier RFQ is no longer open' using errcode='23514';
 end if;
 select coalesce(nullif(o.legal_name,''),o.name),c.display_name into org_name,supplier_name
 from public.organizations o join public.business_contacts c
  on c.id=token_row.supplier_contact_id and c.organization_id=o.id
 where o.id=token_row.organization_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'description',description,'quantity',quantity,'position',position) order by position),'[]'::jsonb)
 into line_data from public.supplier_rfq_lines where rfq_id=rfq.id;
 select * into existing_quote from public.supplier_rfq_quotes
 where rfq_id=rfq.id and supplier_contact_id=token_row.supplier_contact_id;
 update public.supplier_rfq_portal_tokens set access_count=access_count+1,last_accessed_at=now()
 where id=token_row.id;
 return jsonb_build_object(
  'rfq',jsonb_build_object('id',rfq.id,'number',rfq.rfq_number,'title',rfq.title,'description',rfq.description,
   'currency',rfq.currency,'deadline',rfq.response_deadline,'lines',line_data),
  'organization_name',org_name,'supplier_name',supplier_name,
  'expires_at',token_row.expires_at,'already_submitted',existing_quote.id is not null
 );
end;
$$;

create or replace function public.submit_supplier_rfq_quote_portal(
 target_token_hash text,target_quote_reference text,target_delivery_days integer,
 target_valid_until date,target_notes text,target_lines jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare token_row public.supplier_rfq_portal_tokens%rowtype; rfq public.supplier_rfqs%rowtype;
 entry jsonb; rfq_line public.supplier_rfq_lines%rowtype; saved uuid;
 qty numeric(14,3); price bigint; tax numeric(6,3); sub numeric; tax_amt numeric;
 subtotal numeric:=0; tax_total numeric:=0; pos integer:=0;
 prepared_lines jsonb:='[]'::jsonb; seen_line_ids uuid[]:=array[]::uuid[];
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' or target_token_hash !~ '^[0-9a-f]{64}$' then
  raise exception 'Service role required' using errcode='42501';
 end if;
 select * into token_row from public.supplier_rfq_portal_tokens
 where token_hash=target_token_hash;
 if not found then raise exception 'Supplier RFQ link is invalid or expired' using errcode='42501'; end if;
 -- Keep the same RFQ -> token lock order as link replacement/revocation.
 select * into rfq from public.supplier_rfqs
 where id=token_row.rfq_id and organization_id=token_row.organization_id for update;
 if not found then raise exception 'RFQ is no longer available' using errcode='23514'; end if;
 select * into token_row from public.supplier_rfq_portal_tokens
 where id=token_row.id for update;
 if not found or token_row.revoked_at is not null or token_row.expires_at<=now() then
  raise exception 'Supplier RFQ link is invalid or expired' using errcode='42501';
 end if;
 if rfq.status<>'open' or (rfq.response_deadline is not null and rfq.response_deadline<current_date) then
  raise exception 'RFQ is no longer accepting offers' using errcode='23514';
 end if;
 if exists(select 1 from public.supplier_rfq_quotes
  where rfq_id=rfq.id and supplier_contact_id=token_row.supplier_contact_id) then
  raise exception 'Supplier offer already submitted' using errcode='23505';
 end if;
 if (target_quote_reference is not null and char_length(target_quote_reference)>100)
  or (target_delivery_days is not null and target_delivery_days not between 0 and 3650)
  or (target_valid_until is not null and target_valid_until<current_date)
  or (target_notes is not null and char_length(target_notes)>3000)
  or (case when jsonb_typeof(target_lines)='array' then jsonb_array_length(target_lines) not between 1 and 100 else true end) then
  raise exception 'Invalid supplier offer' using errcode='22023';
 end if;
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
  qty:=rfq_line.quantity; price:=(entry->>'unit_price_minor')::bigint; tax:=(entry->>'tax_rate')::numeric;
  if price>9007199254740991 or tax<0 or tax>100 then
   raise exception 'Offer price outside limits' using errcode='22023';
  end if;
  sub:=round(qty*price); tax_amt:=round(sub*tax/100);
  subtotal:=subtotal+sub; tax_total:=tax_total+tax_amt;
  if subtotal+tax_total>9007199254740991 then
   raise exception 'Offer total exceeds supported monetary precision' using errcode='22003';
  end if;
  prepared_lines:=prepared_lines||jsonb_build_array(jsonb_build_object(
   'rfq_line_id',rfq_line.id,'description',rfq_line.description,'quantity',qty,
   'unit_price_minor',price,'tax_rate',tax,'line_subtotal_minor',sub,'line_tax_minor',tax_amt,'line_total_minor',sub+tax_amt
  ));
 end loop;
 if pos<>(select count(*) from public.supplier_rfq_lines where rfq_id=rfq.id) then
  raise exception 'Every requested line must be priced exactly once' using errcode='23514';
 end if;
 if subtotal+tax_total<=0 then raise exception 'Supplier offer total must be greater than zero' using errcode='23514'; end if;
 insert into public.supplier_rfq_quotes(
  organization_id,rfq_id,supplier_contact_id,quote_reference,currency,delivery_days,
  valid_until,notes,subtotal_minor,tax_minor,total_minor,submitted_by,submission_channel
 ) values(
  token_row.organization_id,rfq.id,token_row.supplier_contact_id,nullif(trim(target_quote_reference),''),
  rfq.currency,target_delivery_days,target_valid_until,nullif(trim(target_notes),''),
  subtotal::bigint,tax_total::bigint,(subtotal+tax_total)::bigint,null,'supplier_portal'
 ) returning id into saved;
 for entry in select value from jsonb_array_elements(prepared_lines) loop
  insert into public.supplier_rfq_quote_lines(
   organization_id,rfq_id,quote_id,rfq_line_id,description,quantity,unit_price_minor,tax_rate,
   line_subtotal_minor,line_tax_minor,line_total_minor
  ) values(
   token_row.organization_id,rfq.id,saved,(entry->>'rfq_line_id')::uuid,
   entry->>'description',(entry->>'quantity')::numeric,(entry->>'unit_price_minor')::bigint,
   (entry->>'tax_rate')::numeric,(entry->>'line_subtotal_minor')::bigint,
   (entry->>'line_tax_minor')::bigint,(entry->>'line_total_minor')::bigint
  );
 end loop;
 update public.supplier_rfq_suppliers set response_status='quoted',responded_at=now()
  where rfq_id=rfq.id and supplier_contact_id=token_row.supplier_contact_id;
 update public.supplier_rfq_portal_tokens set access_count=access_count+1,last_accessed_at=now()
  where id=token_row.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(token_row.organization_id,null,'procurement.rfq_quote_submitted_via_portal','supplier_rfq_quote',saved,
  jsonb_build_object('rfq_id',rfq.id,'supplier_contact_id',token_row.supplier_contact_id,
   'submission_channel','supplier_portal','portal_token_id',token_row.id,'total_minor',subtotal+tax_total));
 return saved;
end;
$$;

revoke all on function public.create_supplier_rfq_portal_links(uuid,uuid,integer) from public,anon;
revoke all on function public.revoke_supplier_rfq_portal_links(uuid,uuid) from public,anon;
revoke all on function public.resolve_supplier_rfq_portal(text) from public,anon,authenticated;
revoke all on function public.submit_supplier_rfq_quote_portal(text,text,integer,date,text,jsonb) from public,anon,authenticated;
grant execute on function public.create_supplier_rfq_portal_links(uuid,uuid,integer) to authenticated;
grant execute on function public.revoke_supplier_rfq_portal_links(uuid,uuid) to authenticated;
grant execute on function public.resolve_supplier_rfq_portal(text) to service_role;
grant execute on function public.submit_supplier_rfq_quote_portal(text,text,integer,date,text,jsonb) to service_role;
 then
  raise exception 'Service role required' using errcode='42501';
 end if;
 select * into token_row from public.supplier_rfq_portal_tokens
 where token_hash=target_token_hash for update;
 if not found or token_row.revoked_at is not null or token_row.expires_at<=now()
  or token_row.access_count>=token_row.max_accesses then
  raise exception 'Supplier RFQ link is invalid or expired' using errcode='42501';
 end if;
 select * into rfq from public.supplier_rfqs where id=token_row.rfq_id and organization_id=token_row.organization_id;
 if not found or rfq.status<>'open' or (rfq.response_deadline is not null and rfq.response_deadline<current_date) then
  raise exception 'Supplier RFQ is no longer open' using errcode='23514';
 end if;
 select o.name,c.display_name into org_name,supplier_name
 from public.organizations o join public.business_contacts c
  on c.id=token_row.supplier_contact_id and c.organization_id=o.id
 where o.id=token_row.organization_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'description',description,'quantity',quantity,'position',position) order by position),'[]'::jsonb)
 into line_data from public.supplier_rfq_lines where rfq_id=rfq.id;
 select * into existing_quote from public.supplier_rfq_quotes
 where rfq_id=rfq.id and supplier_contact_id=token_row.supplier_contact_id;
 update public.supplier_rfq_portal_tokens set access_count=access_count+1,last_accessed_at=now()
 where id=token_row.id;
 return jsonb_build_object(
  'rfq',jsonb_build_object('id',rfq.id,'number',rfq.rfq_number,'title',rfq.title,'description',rfq.description,
   'currency',rfq.currency,'deadline',rfq.response_deadline,'lines',line_data),
  'organization_name',org_name,'supplier_name',supplier_name,
  'expires_at',token_row.expires_at,'already_submitted',existing_quote.id is not null
 );
end;
$$;

create or replace function public.submit_supplier_rfq_quote_portal(
 target_token_hash text,target_quote_reference text,target_delivery_days integer,
 target_valid_until date,target_notes text,target_lines jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare token_row public.supplier_rfq_portal_tokens%rowtype; rfq public.supplier_rfqs%rowtype;
 entry jsonb; rfq_line public.supplier_rfq_lines%rowtype; saved uuid;
 qty numeric(14,3); price bigint; tax numeric(6,3); sub numeric; tax_amt numeric;
 subtotal numeric:=0; tax_total numeric:=0; pos integer:=0;
 prepared_lines jsonb:='[]'::jsonb; seen_line_ids uuid[]:=array[]::uuid[];
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' or target_token_hash !~ '^[0-9a-f]{64}$' then
  raise exception 'Service role required' using errcode='42501';
 end if;
 select * into token_row from public.supplier_rfq_portal_tokens
 where token_hash=target_token_hash for update;
 if not found or token_row.revoked_at is not null or token_row.expires_at<=now()
  or token_row.access_count>=token_row.max_accesses then
  raise exception 'Supplier RFQ link is invalid or expired' using errcode='42501';
 end if;
 select * into rfq from public.supplier_rfqs
 where id=token_row.rfq_id and organization_id=token_row.organization_id for update;
 if not found or rfq.status<>'open' or (rfq.response_deadline is not null and rfq.response_deadline<current_date) then
  raise exception 'RFQ is no longer accepting offers' using errcode='23514';
 end if;
 if exists(select 1 from public.supplier_rfq_quotes
  where rfq_id=rfq.id and supplier_contact_id=token_row.supplier_contact_id) then
  raise exception 'Supplier offer already submitted' using errcode='23505';
 end if;
 if (target_quote_reference is not null and char_length(target_quote_reference)>100)
  or (target_delivery_days is not null and target_delivery_days not between 0 and 3650)
  or (target_valid_until is not null and target_valid_until<current_date)
  or (target_notes is not null and char_length(target_notes)>3000)
  or (case when jsonb_typeof(target_lines)='array' then jsonb_array_length(target_lines) not between 1 and 100 else true end) then
  raise exception 'Invalid supplier offer' using errcode='22023';
 end if;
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
  qty:=rfq_line.quantity; price:=(entry->>'unit_price_minor')::bigint; tax:=(entry->>'tax_rate')::numeric;
  if price>9007199254740991 or tax<0 or tax>100 then
   raise exception 'Offer price outside limits' using errcode='22023';
  end if;
  sub:=round(qty*price); tax_amt:=round(sub*tax/100);
  subtotal:=subtotal+sub; tax_total:=tax_total+tax_amt;
  if subtotal+tax_total>9007199254740991 then
   raise exception 'Offer total exceeds supported monetary precision' using errcode='22003';
  end if;
  prepared_lines:=prepared_lines||jsonb_build_array(jsonb_build_object(
   'rfq_line_id',rfq_line.id,'description',rfq_line.description,'quantity',qty,
   'unit_price_minor',price,'tax_rate',tax,'line_subtotal_minor',sub,'line_tax_minor',tax_amt,'line_total_minor',sub+tax_amt
  ));
 end loop;
 if pos<>(select count(*) from public.supplier_rfq_lines where rfq_id=rfq.id) then
  raise exception 'Every requested line must be priced exactly once' using errcode='23514';
 end if;
 if subtotal+tax_total<=0 then raise exception 'Supplier offer total must be greater than zero' using errcode='23514'; end if;
 insert into public.supplier_rfq_quotes(
  organization_id,rfq_id,supplier_contact_id,quote_reference,currency,delivery_days,
  valid_until,notes,subtotal_minor,tax_minor,total_minor,submitted_by,submission_channel
 ) values(
  token_row.organization_id,rfq.id,token_row.supplier_contact_id,nullif(trim(target_quote_reference),''),
  rfq.currency,target_delivery_days,target_valid_until,nullif(trim(target_notes),''),
  subtotal::bigint,tax_total::bigint,(subtotal+tax_total)::bigint,null,'supplier_portal'
 ) returning id into saved;
 for entry in select value from jsonb_array_elements(prepared_lines) loop
  insert into public.supplier_rfq_quote_lines(
   organization_id,rfq_id,quote_id,rfq_line_id,description,quantity,unit_price_minor,tax_rate,
   line_subtotal_minor,line_tax_minor,line_total_minor
  ) values(
   token_row.organization_id,rfq.id,saved,(entry->>'rfq_line_id')::uuid,
   entry->>'description',(entry->>'quantity')::numeric,(entry->>'unit_price_minor')::bigint,
   (entry->>'tax_rate')::numeric,(entry->>'line_subtotal_minor')::bigint,
   (entry->>'line_tax_minor')::bigint,(entry->>'line_total_minor')::bigint
  );
 end loop;
 update public.supplier_rfq_suppliers set response_status='quoted',responded_at=now()
  where rfq_id=rfq.id and supplier_contact_id=token_row.supplier_contact_id;
 update public.supplier_rfq_portal_tokens set access_count=access_count+1,last_accessed_at=now()
  where id=token_row.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(token_row.organization_id,null,'procurement.rfq_quote_submitted_via_portal','supplier_rfq_quote',saved,
  jsonb_build_object('rfq_id',rfq.id,'supplier_contact_id',token_row.supplier_contact_id,
   'submission_channel','supplier_portal','portal_token_id',token_row.id,'total_minor',subtotal+tax_total));
 return saved;
end;
$$;

revoke all on function public.create_supplier_rfq_portal_links(uuid,uuid,integer) from public,anon;
revoke all on function public.revoke_supplier_rfq_portal_links(uuid,uuid) from public,anon;
revoke all on function public.resolve_supplier_rfq_portal(text) from public,anon,authenticated;
revoke all on function public.submit_supplier_rfq_quote_portal(text,text,integer,date,text,jsonb) from public,anon,authenticated;
grant execute on function public.create_supplier_rfq_portal_links(uuid,uuid,integer) to authenticated;
grant execute on function public.revoke_supplier_rfq_portal_links(uuid,uuid) to authenticated;
grant execute on function public.resolve_supplier_rfq_portal(text) to service_role;
grant execute on function public.submit_supplier_rfq_quote_portal(text,text,integer,date,text,jsonb) to service_role;
