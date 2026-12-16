-- Supplier portal: revocable bearer capabilities and append-only supplier decisions.
create table public.purchase_order_supplier_portal_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  purchase_order_id uuid not null,
  token_hash char(64) not null unique,
  expires_at timestamptz not null,
  max_accesses integer not null default 100,
  access_count integer not null default 0,
  last_accessed_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint supplier_portal_token_order_fk foreign key(purchase_order_id,organization_id)
    references public.purchase_orders(id,organization_id) on delete restrict,
  constraint supplier_portal_token_hash check(token_hash ~ '^[0-9a-f]{64}$'),
  constraint supplier_portal_token_expiry check(expires_at > created_at and expires_at <= created_at + interval '30 days'),
  constraint supplier_portal_token_access check(max_accesses between 1 and 500 and access_count between 0 and max_accesses)
);
create index purchase_order_supplier_portal_active_idx
  on public.purchase_order_supplier_portal_tokens(purchase_order_id,expires_at desc)
  where revoked_at is null;

create table public.purchase_order_supplier_responses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  purchase_order_id uuid not null,
  portal_token_id uuid not null references public.purchase_order_supplier_portal_tokens(id) on delete restrict,
  decision text not null,
  message text,
  proposed_delivery_date date,
  submitted_at timestamptz not null default now(),
  constraint supplier_response_order_fk foreign key(purchase_order_id,organization_id)
    references public.purchase_orders(id,organization_id) on delete restrict,
  constraint supplier_response_decision check(decision in ('accepted','declined','change_requested')),
  constraint supplier_response_message check(message is null or char_length(message) <= 3000),
  constraint supplier_response_date check(proposed_delivery_date is null or decision = 'change_requested'),
  constraint supplier_response_one_per_token unique(portal_token_id)
);
create index purchase_order_supplier_responses_latest_idx
  on public.purchase_order_supplier_responses(purchase_order_id,submitted_at desc);

alter table public.purchase_order_supplier_portal_tokens enable row level security;
alter table public.purchase_order_supplier_responses enable row level security;
revoke all on public.purchase_order_supplier_portal_tokens,public.purchase_order_supplier_responses from public,anon,authenticated,service_role;

create or replace function public.create_purchase_order_supplier_portal_link(
  target_organization_id uuid,target_purchase_order_id uuid,target_valid_days integer default 14
) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare order_row public.purchase_orders%rowtype; raw_token text; now_at timestamptz:=now();
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_valid_days not between 1 and 30 then raise exception 'Validity must be between 1 and 30 days' using errcode='22023'; end if;
  select * into order_row from public.purchase_orders
    where id=target_purchase_order_id and organization_id=target_organization_id for update;
  if not found or order_row.status not in ('issued','partially_received','received') then
    raise exception 'Only an issued purchase order can be shared' using errcode='23514';
  end if;
  update public.purchase_order_supplier_portal_tokens set revoked_at=now_at
    where purchase_order_id=order_row.id and organization_id=target_organization_id and revoked_at is null;
  raw_token:=encode(public.gen_random_bytes(32),'hex');
  insert into public.purchase_order_supplier_portal_tokens(
    organization_id,purchase_order_id,token_hash,expires_at,max_accesses,created_by
  ) values(
    target_organization_id,order_row.id,encode(public.digest(raw_token,'sha256'),'hex'),
    now_at + make_interval(days=>target_valid_days),100,auth.uid()
  );
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.supplier_portal_link_created','purchase_order',order_row.id,
    jsonb_build_object('valid_days',target_valid_days,'max_accesses',100));
  return raw_token;
end;
$$;

create or replace function public.revoke_purchase_order_supplier_portal_links(
  target_organization_id uuid,target_purchase_order_id uuid
) returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare changed integer;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  update public.purchase_order_supplier_portal_tokens set revoked_at=now()
    where organization_id=target_organization_id and purchase_order_id=target_purchase_order_id and revoked_at is null;
  get diagnostics changed = row_count;
  if changed > 0 then
    insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
    values(target_organization_id,auth.uid(),'procurement.supplier_portal_link_revoked','purchase_order',target_purchase_order_id,
      jsonb_build_object('revoked_links',changed));
  end if;
  return changed;
end;
$$;

create or replace function public.resolve_purchase_order_supplier_portal(target_token_hash text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare token_row public.purchase_order_supplier_portal_tokens%rowtype;
  order_row public.purchase_orders%rowtype; org_name text; supplier_name text; response_row public.purchase_order_supplier_responses%rowtype;
  line_data jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if target_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into token_row from public.purchase_order_supplier_portal_tokens
    where token_hash=target_token_hash for update;
  if not found or token_row.revoked_at is not null or token_row.expires_at<=now()
    or token_row.access_count>=token_row.max_accesses then return null; end if;
  select * into order_row from public.purchase_orders
    where id=token_row.purchase_order_id and organization_id=token_row.organization_id;
  if not found or order_row.status not in ('issued','partially_received','received') then return null; end if;
  update public.purchase_order_supplier_portal_tokens
    set access_count=access_count+1,last_accessed_at=now() where id=token_row.id;
  select coalesce(nullif(legal_name,''),name) into org_name from public.organizations where id=order_row.organization_id;
  select display_name into supplier_name from public.business_contacts
    where id=order_row.supplier_contact_id and organization_id=order_row.organization_id;
  select coalesce(jsonb_agg(jsonb_build_object(
    'description',description,'quantity',quantity,'received_quantity',received_quantity,
    'unit_price_minor',unit_price_minor,'tax_rate',tax_rate,'line_total_minor',line_total_minor
  ) order by position),'[]'::jsonb) into line_data
  from public.purchase_order_lines where purchase_order_id=order_row.id and organization_id=order_row.organization_id;
  select * into response_row from public.purchase_order_supplier_responses
    where purchase_order_id=order_row.id and organization_id=order_row.organization_id
    order by submitted_at desc limit 1;
  return jsonb_build_object(
    'organization_name',org_name,'supplier_name',supplier_name,
    'order',jsonb_build_object('id',order_row.id,'order_number',order_row.order_number,
      'description',order_row.description,'status',order_row.status,'currency',order_row.currency,
      'issue_date',order_row.issue_date,'expected_date',order_row.expected_date,
      'subtotal_minor',order_row.subtotal_minor,'tax_minor',order_row.tax_minor,
      'total_minor',order_row.total_minor,'notes',order_row.notes),
    'lines',line_data,
    'already_responded',exists(select 1 from public.purchase_order_supplier_responses where portal_token_id=token_row.id),
    'latest_response',case when response_row.id is null then null else jsonb_build_object(
      'decision',response_row.decision,'message',response_row.message,
      'proposed_delivery_date',response_row.proposed_delivery_date,'submitted_at',response_row.submitted_at
    ) end,
    'expires_at',token_row.expires_at
  );
end;
$$;

create or replace function public.respond_to_purchase_order_supplier_portal(
  target_token_hash text,target_decision text,target_message text default null,target_proposed_delivery_date date default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare token_row public.purchase_order_supplier_portal_tokens%rowtype;
  order_row public.purchase_orders%rowtype; response_id uuid; portal_token_id uuid;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if target_token_hash !~ '^[0-9a-f]{64}
  if exists(select 1 from public.purchase_order_supplier_responses where portal_token_id=token_row.id) then
    raise exception 'A response has already been submitted for this link' using errcode='23514';
  end if;
  insert into public.purchase_order_supplier_responses(
    organization_id,purchase_order_id,portal_token_id,decision,message,proposed_delivery_date
  ) values(
    token_row.organization_id,order_row.id,token_row.id,target_decision,nullif(trim(target_message),''),
    target_proposed_delivery_date
  ) returning id into response_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(token_row.organization_id,null,'procurement.supplier_response_received','purchase_order',order_row.id,
    jsonb_build_object('decision',target_decision,'has_message',target_message is not null,
      'has_proposed_delivery_date',target_proposed_delivery_date is not null));
  return response_id;
end;
$$;

create or replace function public.guard_purchase_order_supplier_response_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin raise exception 'Supplier response history is append-only' using errcode='55000'; end;
$$;
create trigger purchase_order_supplier_responses_immutable
before update or delete on public.purchase_order_supplier_responses
for each row execute function public.guard_purchase_order_supplier_response_immutable();


create or replace function public.list_purchase_order_supplier_responses(target_organization_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $supplier_portal$
declare result jsonb;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'purchase_order_id',r.purchase_order_id,'order_number',po.order_number,
    'supplier_name',c.display_name,'decision',r.decision,'message',r.message,
    'proposed_delivery_date',r.proposed_delivery_date,'submitted_at',r.submitted_at
  ) order by r.submitted_at desc),'[]'::jsonb)
  into result
  from (
    select * from public.purchase_order_supplier_responses
    where organization_id=target_organization_id
    order by submitted_at desc limit 100
  ) r
  join public.purchase_orders po on po.id=r.purchase_order_id and po.organization_id=r.organization_id
  join public.business_contacts c on c.id=po.supplier_contact_id and c.organization_id=po.organization_id;
  return result;
end;
$supplier_portal$;revoke all on function public.list_purchase_order_supplier_responses(uuid) from public,anon;
grant execute on function public.list_purchase_order_supplier_responses(uuid) to authenticated;

revoke all on function public.guard_purchase_order_supplier_response_immutable() from public;
revoke all on function public.create_purchase_order_supplier_portal_link(uuid,uuid,integer) from public;
revoke all on function public.revoke_purchase_order_supplier_portal_links(uuid,uuid) from public;
revoke all on function public.resolve_purchase_order_supplier_portal(text) from public,anon,authenticated;
revoke all on function public.respond_to_purchase_order_supplier_portal(text,text,text,date) from public,anon,authenticated;
grant execute on function public.create_purchase_order_supplier_portal_link(uuid,uuid,integer) to authenticated;
grant execute on function public.revoke_purchase_order_supplier_portal_links(uuid,uuid) to authenticated;
grant execute on function public.resolve_purchase_order_supplier_portal(text) to service_role;
grant execute on function public.respond_to_purchase_order_supplier_portal(text,text,text,date) to service_role;

    or target_decision not in ('accepted','declined','change_requested')
    or (target_message is not null and char_length(target_message)>3000)
    or (target_proposed_delivery_date is not null and target_decision<>'change_requested')
    or (target_decision='change_requested' and target_proposed_delivery_date is null) then
    raise exception 'Invalid supplier response' using errcode='22023';
  end if;
  -- Lock order first, then token: link replacement uses the same order->token lock order.
  select * into token_row from public.purchase_order_supplier_portal_tokens
    where token_hash=target_token_hash;
  if not found then raise exception 'Supplier portal link is no longer valid' using errcode='42501'; end if;
  portal_token_id:=token_row.id;
  select * into order_row from public.purchase_orders
    where id=token_row.purchase_order_id and organization_id=token_row.organization_id for update;
  if not found or order_row.status not in ('issued','partially_received','received') then
    raise exception 'Purchase order is no longer open for supplier response' using errcode='23514';
  end if;
  select * into token_row from public.purchase_order_supplier_portal_tokens where id=portal_token_id for update;
  if not found or token_row.revoked_at is not null or token_row.expires_at<=now() then
    raise exception 'Supplier portal link is no longer valid' using errcode='42501';
  end if;
  if exists(select 1 from public.purchase_order_supplier_responses where portal_token_id=token_row.id) then
    raise exception 'A response has already been submitted for this link' using errcode='23514';
  end if;
  insert into public.purchase_order_supplier_responses(
    organization_id,purchase_order_id,portal_token_id,decision,message,proposed_delivery_date
  ) values(
    token_row.organization_id,order_row.id,token_row.id,target_decision,nullif(trim(target_message),''),
    target_proposed_delivery_date
  ) returning id into response_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(token_row.organization_id,null,'procurement.supplier_response_received','purchase_order',order_row.id,
    jsonb_build_object('decision',target_decision,'has_message',target_message is not null,
      'has_proposed_delivery_date',target_proposed_delivery_date is not null));
  return response_id;
end;
$$;

create or replace function public.guard_purchase_order_supplier_response_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin raise exception 'Supplier response history is append-only' using errcode='55000'; end;
$$;
create trigger purchase_order_supplier_responses_immutable
before update or delete on public.purchase_order_supplier_responses
for each row execute function public.guard_purchase_order_supplier_response_immutable();


create or replace function public.list_purchase_order_supplier_responses(target_organization_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $supplier_portal$
declare result jsonb;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'purchase_order_id',r.purchase_order_id,'order_number',po.order_number,
    'supplier_name',c.display_name,'decision',r.decision,'message',r.message,
    'proposed_delivery_date',r.proposed_delivery_date,'submitted_at',r.submitted_at
  ) order by r.submitted_at desc),'[]'::jsonb)
  into result
  from (
    select * from public.purchase_order_supplier_responses
    where organization_id=target_organization_id
    order by submitted_at desc limit 100
  ) r
  join public.purchase_orders po on po.id=r.purchase_order_id and po.organization_id=r.organization_id
  join public.business_contacts c on c.id=po.supplier_contact_id and c.organization_id=po.organization_id;
  return result;
end;
$supplier_portal$;revoke all on function public.list_purchase_order_supplier_responses(uuid) from public,anon;
grant execute on function public.list_purchase_order_supplier_responses(uuid) to authenticated;

revoke all on function public.create_purchase_order_supplier_portal_link(uuid,uuid,integer) from public;
revoke all on function public.revoke_purchase_order_supplier_portal_links(uuid,uuid) from public;
revoke all on function public.resolve_purchase_order_supplier_portal(text) from public,anon,authenticated;
revoke all on function public.respond_to_purchase_order_supplier_portal(text,text,text,date) from public,anon,authenticated;
grant execute on function public.create_purchase_order_supplier_portal_link(uuid,uuid,integer) to authenticated;
grant execute on function public.revoke_purchase_order_supplier_portal_links(uuid,uuid) to authenticated;
grant execute on function public.resolve_purchase_order_supplier_portal(text) to service_role;
grant execute on function public.respond_to_purchase_order_supplier_portal(text,text,text,date) to service_role;
