-- Supplier RFQ collaboration: private threaded messages, attachments and negotiated quote revisions.
create table public.supplier_rfq_messages (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 rfq_id uuid not null,
 supplier_contact_id uuid not null,
 sender_kind text not null check(sender_kind in ('buyer','supplier')),
 sender_user_id uuid references auth.users(id) on delete set null,
 body text not null check(char_length(trim(body)) between 1 and 5000),
 created_at timestamptz not null default now(),
 constraint supplier_rfq_messages_supplier foreign key(supplier_contact_id,organization_id)
  references public.business_contacts(id,organization_id) on delete restrict,
 constraint supplier_rfq_messages_rfq foreign key(rfq_id,organization_id)
  references public.supplier_rfqs(id,organization_id) on delete restrict
);
create index supplier_rfq_messages_thread_idx on public.supplier_rfq_messages(rfq_id,supplier_contact_id,created_at);
alter table public.supplier_rfq_messages enable row level security;
grant select on public.supplier_rfq_messages to authenticated;
create policy supplier_rfq_messages_select_members on public.supplier_rfq_messages
 for select to authenticated using(public.is_org_member(organization_id));

create table public.supplier_rfq_quote_revisions (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 rfq_id uuid not null,
 supplier_contact_id uuid not null,
 original_quote_id uuid not null references public.supplier_rfq_quotes(id) on delete restrict,
 revision_number integer not null,
 quote_reference text,
 delivery_days integer,
 valid_until date,
 notes text,
 lines jsonb not null,
 subtotal_minor bigint not null,
 tax_minor bigint not null,
 total_minor bigint not null,
 status text not null default 'pending' check(status in ('pending','accepted','rejected','superseded')),
 submitted_at timestamptz not null default now(),
 submitted_by uuid references auth.users(id) on delete set null,
 constraint supplier_rfq_quote_revisions_supplier foreign key(supplier_contact_id,organization_id)
  references public.business_contacts(id,organization_id) on delete restrict,
 constraint supplier_rfq_quote_revisions_rfq foreign key(rfq_id,organization_id)
  references public.supplier_rfqs(id,organization_id) on delete restrict,
 constraint supplier_rfq_quote_revisions_original foreign key(original_quote_id,rfq_id)
  references public.supplier_rfq_quotes(id,rfq_id) on delete restrict,
 constraint supplier_rfq_quote_revisions_number unique(original_quote_id,revision_number),
 constraint supplier_rfq_quote_revisions_amount check(subtotal_minor>=0 and tax_minor>=0 and total_minor=subtotal_minor+tax_minor and total_minor>0),
 constraint supplier_rfq_quote_revisions_delivery check(delivery_days is null or delivery_days between 0 and 3650),
 constraint supplier_rfq_quote_revisions_reference check(quote_reference is null or char_length(quote_reference)<=100),
 constraint supplier_rfq_quote_revisions_notes check(notes is null or char_length(notes)<=3000),
 constraint supplier_rfq_quote_revisions_lines check(jsonb_typeof(lines)='array' and jsonb_array_length(lines) between 1 and 100)
);
create index supplier_rfq_quote_revisions_pending_idx on public.supplier_rfq_quote_revisions(rfq_id,supplier_contact_id,submitted_at desc) where status='pending';
alter table public.supplier_rfq_quote_revisions enable row level security;
grant select on public.supplier_rfq_quote_revisions to authenticated;
create policy supplier_rfq_quote_revisions_select_members on public.supplier_rfq_quote_revisions
 for select to authenticated using(public.is_org_member(organization_id));

create table public.supplier_rfq_attachment_upload_tickets (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 rfq_id uuid not null,
 supplier_contact_id uuid not null,
 invitation_link_id uuid not null references public.supplier_rfq_invitation_links(id) on delete cascade,
 object_path text not null unique,
 original_name text not null,
 mime_type text not null,
 byte_size bigint not null,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 consumed_at timestamptz,
 constraint supplier_rfq_attachment_ticket_rfq foreign key(rfq_id,organization_id)
  references public.supplier_rfqs(id,organization_id) on delete restrict,
 constraint supplier_rfq_attachment_ticket_supplier foreign key(supplier_contact_id,organization_id)
  references public.business_contacts(id,organization_id) on delete restrict,
 constraint supplier_rfq_attachment_ticket_size check(byte_size between 1 and 20971520),
 constraint supplier_rfq_attachment_ticket_name check(char_length(original_name) between 1 and 180),
 constraint supplier_rfq_attachment_ticket_mime check(mime_type in ('application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))
);
alter table public.supplier_rfq_attachment_upload_tickets enable row level security;
revoke all on public.supplier_rfq_attachment_upload_tickets from public,anon,authenticated;

create table public.supplier_rfq_attachments (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 rfq_id uuid not null,
 supplier_contact_id uuid not null,
 message_id uuid references public.supplier_rfq_messages(id) on delete set null,
 object_path text not null unique,
 original_name text not null,
 mime_type text not null,
 byte_size bigint not null,
 uploaded_at timestamptz not null default now(),
 constraint supplier_rfq_attachment_rfq foreign key(rfq_id,organization_id)
  references public.supplier_rfqs(id,organization_id) on delete restrict,
 constraint supplier_rfq_attachment_supplier foreign key(supplier_contact_id,organization_id)
  references public.business_contacts(id,organization_id) on delete restrict,
 constraint supplier_rfq_attachment_message foreign key(message_id) references public.supplier_rfq_messages(id) on delete set null,
 constraint supplier_rfq_attachment_size check(byte_size between 1 and 20971520)
);
alter table public.supplier_rfq_attachments enable row level security;
grant select on public.supplier_rfq_attachments to authenticated;
create policy supplier_rfq_attachments_select_members on public.supplier_rfq_attachments
 for select to authenticated using(public.is_org_member(organization_id));

-- Keep supplier links usable for post-submission clarifications and negotiated revisions.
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
  and (r.response_deadline is null or r.response_deadline>=current_date) for update;
 if not found then raise exception 'RFQ is not open' using errcode='23514'; end if;
 if not exists(select 1 from public.supplier_rfq_suppliers s
  join public.business_contacts c on c.id=s.supplier_contact_id and c.organization_id=s.organization_id
  where s.rfq_id=target_rfq_id and s.organization_id=target_organization_id
   and s.supplier_contact_id=target_supplier_contact_id and s.response_status in ('invited','quoted')
   and c.archived_at is null and c.email is not null and length(trim(c.email))>3) then
  raise exception 'Supplier is not eligible for a portal invitation' using errcode='23514';
 end if;
 update public.supplier_rfq_invitation_links l set revoked_at=now()
 where l.organization_id=target_organization_id and l.rfq_id=target_rfq_id
  and l.supplier_contact_id=target_supplier_contact_id and l.revoked_at is null;
 deadline:=now()+make_interval(days=>target_expiry_days);
 insert into public.supplier_rfq_invitation_links(organization_id,rfq_id,supplier_contact_id,token_hash,created_by,expires_at)
 values(target_organization_id,target_rfq_id,target_supplier_contact_id,target_token_hash,auth.uid(),deadline)
 returning supplier_rfq_invitation_links.id,supplier_rfq_invitation_links.expires_at into saved_id,deadline;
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
declare link_row public.supplier_rfq_invitation_links%rowtype; rfq public.supplier_rfqs%rowtype; result jsonb;
begin
 if target_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;
 select * into link_row from public.supplier_rfq_invitation_links l
 where l.token_hash=target_token_hash and l.revoked_at is null and l.expires_at>now() for update;
 if not found then return null; end if;
 select * into rfq from public.supplier_rfqs r where r.id=link_row.rfq_id
 and r.organization_id=link_row.organization_id and r.status='open'
 and (r.response_deadline is null or r.response_deadline>=current_date);
 if not found then return null; end if;
 select jsonb_build_object(
  'rfq_number',rfq.rfq_number,'title',rfq.title,'description',rfq.description,'currency',rfq.currency,
  'response_deadline',rfq.response_deadline,'organization_name',o.name,'supplier_name',c.display_name,
  'expires_at',link_row.expires_at,
  'has_submitted_quote',exists(select 1 from public.supplier_rfq_quotes q where q.rfq_id=rfq.id and q.supplier_contact_id=link_row.supplier_contact_id),
  'lines',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'description',l.description,'quantity',l.quantity) order by l.position)
   from public.supplier_rfq_lines l where l.rfq_id=rfq.id),'[]'::jsonb)
 ) into result from public.organizations o join public.business_contacts c
 on c.id=link_row.supplier_contact_id and c.organization_id=link_row.organization_id where o.id=link_row.organization_id;
 update public.supplier_rfq_invitation_links set access_count=access_count+1,last_accessed_at=now() where id=link_row.id;
 return result;
end;
$$;
revoke all on function public.resolve_supplier_rfq_invitation(text) from public,authenticated;
grant execute on function public.resolve_supplier_rfq_invitation(text) to anon;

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
 insert into public.supplier_rfq_messages(organization_id,rfq_id,supplier_contact_id,sender_kind,body)
 values(l.organization_id,l.rfq_id,l.supplier_contact_id,'supplier',trim(target_body)) returning id into saved;
 return saved;
end;
$$;
create or replace function public.list_supplier_rfq_messages_by_invitation(target_token_hash text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.supplier_rfq_invitation_links%rowtype; result jsonb;
begin
 if target_token_hash !~ '^[0-9a-f]{64}$' then return '[]'::jsonb; end if;
 select * into l from public.supplier_rfq_invitation_links where token_hash=target_token_hash and revoked_at is null and expires_at>now();
 if not found then return '[]'::jsonb; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender_kind',m.sender_kind,'body',m.body,'created_at',m.created_at) order by m.created_at),'[]'::jsonb)
 into result from public.supplier_rfq_messages m where m.rfq_id=l.rfq_id and m.supplier_contact_id=l.supplier_contact_id;
 return result;
end;
$$;
revoke all on function public.send_supplier_rfq_message_by_invitation(text,text) from public,authenticated;
revoke all on function public.list_supplier_rfq_messages_by_invitation(text) from public,authenticated;
grant execute on function public.send_supplier_rfq_message_by_invitation(text,text) to anon;
grant execute on function public.list_supplier_rfq_messages_by_invitation(text) to anon;

create or replace function public.send_supplier_rfq_message(target_organization_id uuid,target_rfq_id uuid,target_supplier_contact_id uuid,target_body text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare saved uuid;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 if target_body is null or char_length(trim(target_body)) not between 1 and 5000 then raise exception 'Invalid message' using errcode='22023'; end if;
 if not exists(select 1 from public.supplier_rfqs where id=target_rfq_id and organization_id=target_organization_id and status='open')
 or not exists(select 1 from public.supplier_rfq_suppliers where rfq_id=target_rfq_id and organization_id=target_organization_id and supplier_contact_id=target_supplier_contact_id) then
 raise exception 'Supplier thread unavailable' using errcode='23514'; end if;
 insert into public.supplier_rfq_messages(organization_id,rfq_id,supplier_contact_id,sender_kind,sender_user_id,body)
 values(target_organization_id,target_rfq_id,target_supplier_contact_id,'buyer',auth.uid(),trim(target_body)) returning id into saved;
 return saved;
end;
$$;
create or replace function public.list_supplier_rfq_messages(target_organization_id uuid,target_rfq_id uuid,target_supplier_contact_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_org_member(target_organization_id) then raise exception 'Membership required' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender_kind',m.sender_kind,'body',m.body,'created_at',m.created_at) order by m.created_at),'[]'::jsonb)
 into result from public.supplier_rfq_messages m where m.organization_id=target_organization_id and m.rfq_id=target_rfq_id and m.supplier_contact_id=target_supplier_contact_id;
 return result;
end;
$$;
revoke all on function public.send_supplier_rfq_message(uuid,uuid,uuid,text) from public,anon;
revoke all on function public.list_supplier_rfq_messages(uuid,uuid,uuid) from public,anon;
grant execute on function public.send_supplier_rfq_message(uuid,uuid,uuid,text) to authenticated;
grant execute on function public.list_supplier_rfq_messages(uuid,uuid,uuid) to authenticated;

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

create or replace function public.award_supplier_rfq_quote_revision(target_organization_id uuid,target_rfq_id uuid,target_revision_id uuid,target_issue_date date,target_expected_date date,target_notes text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.supplier_rfqs%rowtype; v public.supplier_rfq_quote_revisions%rowtype; po uuid; po_lines jsonb;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 select * into r from public.supplier_rfqs where id=target_rfq_id and organization_id=target_organization_id for update;
 if not found or r.status<>'open' then raise exception 'Only open RFQs can be awarded' using errcode='23514'; end if;
 select * into v from public.supplier_rfq_quote_revisions where id=target_revision_id and rfq_id=r.id and organization_id=target_organization_id for update;
 if not found or v.status<>'pending' or (v.valid_until is not null and v.valid_until<current_date) then raise exception 'Revision unavailable or expired' using errcode='23514'; end if;
 if target_issue_date is null or (target_expected_date is not null and target_expected_date<target_issue_date) or (target_notes is not null and char_length(target_notes)>5000) then raise exception 'Invalid order dates' using errcode='22023'; end if;
 select jsonb_agg(jsonb_build_object('description',x->>'description','quantity',x->'quantity','unit_price_minor',x->'unit_price_minor','tax_rate',x->'tax_rate') order by n)
 into po_lines from jsonb_array_elements(v.lines) with ordinality as t(x,n);
 po:=public.create_purchase_order(target_organization_id,v.supplier_contact_id,r.title,r.currency,target_issue_date,target_expected_date,target_notes,po_lines);
 update public.supplier_rfq_quote_revisions set status='accepted' where original_quote_id=v.original_quote_id and id=v.id;
 update public.supplier_rfq_quote_revisions set status='rejected' where original_quote_id=v.original_quote_id and id<>v.id and status='pending';
 update public.supplier_rfq_quotes set status=case when id=v.original_quote_id then 'selected' else 'declined' end where rfq_id=r.id;
 update public.supplier_rfqs set status='awarded',awarded_quote_id=v.original_quote_id,purchase_order_id=po where id=r.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'procurement.rfq_revision_awarded','supplier_rfq',r.id,jsonb_build_object('quote_id',v.original_quote_id,'revision_id',v.id,'purchase_order_id',po));
 return po;
end;
$$;
revoke all on function public.award_supplier_rfq_quote_revision(uuid,uuid,uuid,date,date,text) from public,anon;
grant execute on function public.award_supplier_rfq_quote_revision(uuid,uuid,uuid,date,date,text) to authenticated;

create or replace function public.create_supplier_rfq_attachment_ticket(target_token_hash text,target_name text,target_mime text,target_size bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.supplier_rfq_invitation_links%rowtype; ticket uuid; path text;
begin
 if target_token_hash !~ '^[0-9a-f]{64}$' or char_length(target_name) not between 1 and 180
 or target_mime not in ('application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
 or target_size not between 1 and 20971520 then raise exception 'Invalid attachment' using errcode='22023'; end if;
 select * into l from public.supplier_rfq_invitation_links where token_hash=target_token_hash and revoked_at is null and expires_at>now() for update;
 if not found then raise exception 'Invitation expired' using errcode='42501'; end if;
 insert into public.supplier_rfq_attachment_upload_tickets(organization_id,rfq_id,supplier_contact_id,invitation_link_id,object_path,original_name,mime_type,byte_size,expires_at)
 values(l.organization_id,l.rfq_id,l.supplier_contact_id,l.id,'supplier-rfq/'||gen_random_uuid()::text||'/'||gen_random_uuid()::text,target_name,target_mime,target_size,now()+interval '15 minutes')
 returning id,object_path into ticket,path;
 return jsonb_build_object('ticket_id',ticket,'object_path',path,'bucket','pactora-private-documents');
end;
$$;
create or replace function public.can_upload_supplier_rfq_object(target_path text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from public.supplier_rfq_attachment_upload_tickets t
 where t.object_path=target_path and t.consumed_at is null and t.expires_at>now());
$$;
create or replace function public.finalize_supplier_rfq_attachment(target_token_hash text,target_path text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.supplier_rfq_invitation_links%rowtype; t public.supplier_rfq_attachment_upload_tickets%rowtype; saved uuid;
begin
 select * into l from public.supplier_rfq_invitation_links where token_hash=target_token_hash and revoked_at is null and expires_at>now();
 if not found then raise exception 'Invitation expired' using errcode='42501'; end if;
 select * into t from public.supplier_rfq_attachment_upload_tickets where object_path=target_path and invitation_link_id=l.id and consumed_at is null and expires_at>now() for update;
 if not found then raise exception 'Upload ticket invalid' using errcode='42501'; end if;
 if not exists(select 1 from storage.objects where bucket_id='pactora-private-documents' and name=target_path) then raise exception 'Uploaded object missing' using errcode='23514'; end if;
 insert into public.supplier_rfq_attachments(organization_id,rfq_id,supplier_contact_id,object_path,original_name,mime_type,byte_size)
 values(t.organization_id,t.rfq_id,t.supplier_contact_id,t.object_path,t.original_name,t.mime_type,t.byte_size) returning id into saved;
 update public.supplier_rfq_attachment_upload_tickets set consumed_at=now() where id=t.id;
 return jsonb_build_object('id',saved,'name',t.original_name,'mime_type',t.mime_type,'byte_size',t.byte_size);
end;
$$;
revoke all on function public.create_supplier_rfq_attachment_ticket(text,text,text,bigint) from public,authenticated;
revoke all on function public.finalize_supplier_rfq_attachment(text,text) from public,authenticated;
grant execute on function public.create_supplier_rfq_attachment_ticket(text,text,text,bigint) to anon;
grant execute on function public.finalize_supplier_rfq_attachment(text,text) to anon;
revoke all on function public.can_upload_supplier_rfq_object(text) from public,authenticated;
grant execute on function public.can_upload_supplier_rfq_object(text) to anon,authenticated;

create policy pactora_supplier_rfq_attachment_upload_anon
on storage.objects for insert to anon
with check(bucket_id='pactora-private-documents' and public.can_upload_supplier_rfq_object(name));
create policy pactora_supplier_rfq_attachment_read_members
on storage.objects for select to authenticated
using(bucket_id='pactora-private-documents' and exists(
 select 1 from public.supplier_rfq_attachments a where a.object_path=storage.objects.name and public.is_org_member(a.organization_id)
));

revoke all on public.supplier_rfq_messages,public.supplier_rfq_quote_revisions,public.supplier_rfq_attachments from anon;
revoke all on public.supplier_rfq_messages,public.supplier_rfq_quote_revisions,public.supplier_rfq_attachments from authenticated;
grant select on public.supplier_rfq_messages,public.supplier_rfq_quote_revisions,public.supplier_rfq_attachments to authenticated;
