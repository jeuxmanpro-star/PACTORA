-- Close every pending revision once an RFQ is awarded, including other suppliers' negotiations.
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
 update public.supplier_rfq_quote_revisions set status='rejected' where rfq_id=r.id and id<>v.id and status='pending';
 update public.supplier_rfq_quotes set status=case when id=v.original_quote_id then 'selected' else 'declined' end where rfq_id=r.id;
 update public.supplier_rfqs set status='awarded',awarded_quote_id=v.original_quote_id,purchase_order_id=po where id=r.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'procurement.rfq_revision_awarded','supplier_rfq',r.id,jsonb_build_object('quote_id',v.original_quote_id,'revision_id',v.id,'purchase_order_id',po));
 return po;
end;
$$;
