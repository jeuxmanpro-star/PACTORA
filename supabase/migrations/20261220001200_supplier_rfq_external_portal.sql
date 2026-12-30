-- External supplier RFQ portal: one-time-visible bearer links, hashed at rest.
create table public.supplier_rfq_invitation_links (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 rfq_id uuid not null,
 supplier_contact_id uuid not null,
 token_hash text not null unique,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 last_accessed_at timestamptz,
 access_count integer not null default 0,
 constraint supplier_rfq_invitation_links_parent foreign key(rfq_id,organization_id)
  references public.supplier_rfqs(id,organization_id) on delete restrict,
 constraint supplier_rfq_invitation_links_supplier foreign key(supplier_contact_id,organization_id)
  references public.business_contacts(id,organization_id) on delete restrict,
 constraint supplier_rfq_invitation_links_token_hash check(token_hash ~ '^[0-9a-f]{64}$'),
 constraint supplier_rfq_invitation_links_expiry check(expires_at>created_at and expires_at<=created_at+interval '30 days'),
 constraint supplier_rfq_invitation_links_access check(access_count>=0)
);
create index supplier_rfq_invitation_links_active_idx
 on public.supplier_rfq_invitation_links(organization_id,rfq_id,supplier_contact_id,expires_at desc)
 where revoked_at is null;
alter table public.supplier_rfq_invitation_links enable row level security;
revoke all on table public.supplier_rfq_invitation_links from public,anon,authenticated;

create or replace function public.create_supplier_rfq_invitation(
 target_organization_id uuid,target_rfq_id uuid,target_supplier_contact_id uuid,
 target_token_hash text,target_expiry_days integer default 14
) returns table(id uuid,expires_at timestamptz)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare saved_id uuid; deadline timestamptz;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then
  raise exception 'Manager role required' using errcode='42501';
 end if;
 if target_token_hash !~ '^[0-9a-f]{64}$' or target_expiry_days not between 1 and 30 then
  raise exception 'Invalid invitation parameters' using errcode='22023';
 end if;
 perform 1 from public.supplier_rfqs r
 where r.id=target_rfq_id and r.organization_id=target_organization_id and r.status='open'
  and (r.response_deadline is null or r.response_deadline>=current_date)
 for update;
 if not found then raise exception 'RFQ is not open' using errcode='23514'; end if;
 if not exists(select 1 from public.supplier_rfq_suppliers s
  join public.business_contacts c on c.id=s.supplier_contact_id and c.organization_id=s.organization_id
  where s.rfq_id=target_rfq_id and s.organization_id=target_organization_id
   and s.supplier_contact_id=target_supplier_contact_id and s.response_status='invited'
   and c.archived_at is null and c.email is not null and length(trim(c.email))>3) then
  raise exception 'Supplier is not eligible for a portal invitation' using errcode='23514';
 end if;
 update public.supplier_rfq_invitation_links l set revoked_at=now()
 where l.organization_id=target_organization_id and l.rfq_id=target_rfq_id
  and l.supplier_contact_id=target_supplier_contact_id and l.revoked_at is null;
 deadline:=now()+make_interval(days=>target_expiry_days);
 insert into public.supplier_rfq_invitation_links(
  organization_id,rfq_id,supplier_contact_id,token_hash,created_by,expires_at
 ) values(target_organization_id,target_rfq_id,target_supplier_contact_id,target_token_hash,auth.uid(),deadline)
 returning supplier_rfq_invitation_links.id,supplier_rfq_invitation_links.expires_at
 into saved_id,deadline;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'procurement.rfq_supplier_invited','supplier_rfq',target_rfq_id,
  jsonb_build_object('supplier_contact_id',target_supplier_contact_id,'invitation_id',saved_id,'expires_at',deadline));
 return query select saved_id,deadline;
end;
$$;
revoke all on function public.create_supplier_rfq_invitation(uuid,uuid,uuid,text,integer) from public,anon;
grant execute on function public.create_supplier_rfq_invitation(uuid,uuid,uuid,text,integer) to authenticated;

create or replace function public.resolve_supplier_rfq_invitation(target_token_hash text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare link_row public.supplier_rfq_invitation_links%rowtype; rfq public.supplier_rfqs%rowtype;
 result jsonb;
begin
 if target_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;
 select * into link_row from public.supplier_rfq_invitation_links l
 where l.token_hash=target_token_hash and l.revoked_at is null and l.expires_at>now()
 for update;
 if not found then return null; end if;
 select * into rfq from public.supplier_rfqs r
 where r.id=link_row.rfq_id and r.organization_id=link_row.organization_id
  and r.status='open' and (r.response_deadline is null or r.response_deadline>=current_date);
 if not found then return null; end if;
 if exists(select 1 from public.supplier_rfq_quotes q
  where q.rfq_id=rfq.id and q.supplier_contact_id=link_row.supplier_contact_id) then return null; end if;
 select jsonb_build_object(
  'rfq_number',rfq.rfq_number,'title',rfq.title,'description',rfq.description,
  'currency',rfq.currency,'response_deadline',rfq.response_deadline,
  'organization_name',o.name,'supplier_name',c.display_name,
  'expires_at',link_row.expires_at,
  'lines',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'description',l.description,'quantity',l.quantity) order by l.position)
    from public.supplier_rfq_lines l where l.rfq_id=rfq.id),'[]'::jsonb)
 ) into result
 from public.organizations o join public.business_contacts c
  on c.id=link_row.supplier_contact_id and c.organization_id=link_row.organization_id
 where o.id=link_row.organization_id;
 update public.supplier_rfq_invitation_links
 set access_count=access_count+1,last_accessed_at=now() where id=link_row.id;
 return result;
end;
$$;
revoke all on function public.resolve_supplier_rfq_invitation(text) from public,authenticated;
grant execute on function public.resolve_supplier_rfq_invitation(text) to anon;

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
 update public.supplier_rfq_invitation_links set revoked_at=now() where id=link_row.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(link_row.organization_id,link_row.created_by,'procurement.rfq_quote_submitted_by_supplier','supplier_rfq_quote',quote_id,
  jsonb_build_object('rfq_id',rfq.id,'supplier_contact_id',link_row.supplier_contact_id,'total_minor',subtotal+tax_total));
 return quote_id;
end;
$$;
revoke all on function public.submit_supplier_rfq_quote_by_invitation(text,text,integer,date,text,jsonb) from public,authenticated;
grant execute on function public.submit_supplier_rfq_quote_by_invitation(text,text,integer,date,text,jsonb) to anon;
