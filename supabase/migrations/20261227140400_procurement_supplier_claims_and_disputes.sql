-- Supplier claims and dispute resolution: auditable case state, secure supplier replies,
-- and evidence-backed outcomes. Credit/refund references are recorded as evidence only;
-- this workflow never posts or mutates the expense/payment ledger.
create table public.purchase_order_supplier_claims (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  purchase_order_id uuid not null,
  claim_number text not null,
  category text not null check (category in ('short_delivery','damaged_goods','quality_rejection','pricing','documentation','other')),
  severity text not null default 'normal' check (severity in ('low','normal','high','critical')),
  requested_resolution text not null check (requested_resolution in ('replacement_goods','supplier_credit_note','refund','price_correction','written_explanation')),
  status text not null default 'open' check (status in ('open','awaiting_supplier','response_received','under_review','resolved','closed')),
  subject text not null check (char_length(trim(subject)) between 5 and 180),
  description text not null check (char_length(trim(description)) between 10 and 5000),
  purchase_order_line_id uuid,
  goods_receipt_line_id uuid,
  inspection_id uuid references public.goods_receipt_inspections(id) on delete restrict,
  affected_quantity numeric(14,3),
  requested_amount_minor bigint,
  currency varchar(3) not null,
  supplier_response_due_at timestamptz,
  resolution_code text check (resolution_code is null or resolution_code in (
    'replacement_received','supplier_credit_note_received','refund_received',
    'price_correction_confirmed','explanation_accepted','claim_rejected','no_action'
  )),
  resolution_note text,
  supplier_credit_note_reference text,
  supplier_credit_amount_minor bigint,
  resolved_by uuid references auth.users(id) on delete restrict,
  resolved_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint supplier_claim_id_org_unique unique(id,organization_id),
  constraint supplier_claim_order_fk foreign key(purchase_order_id,organization_id)
    references public.purchase_orders(id,organization_id) on delete restrict,
  constraint supplier_claim_order_line_fk foreign key(purchase_order_line_id,purchase_order_id)
    references public.purchase_order_lines(id,purchase_order_id) on delete restrict,
  constraint supplier_claim_receipt_line_fk foreign key(goods_receipt_line_id)
    references public.goods_receipt_lines(id) on delete restrict,
  constraint supplier_claim_number_unique unique(organization_id,claim_number),
  constraint supplier_claim_currency check(currency ~ '^[A-Z]{3}$'),
  constraint supplier_claim_quantity check(affected_quantity is null or (affected_quantity>0 and affected_quantity<=1000000)),
  constraint supplier_claim_amount check(requested_amount_minor is null or requested_amount_minor between 0 and 9007199254740991),
  constraint supplier_claim_credit_amount check(supplier_credit_amount_minor is null or supplier_credit_amount_minor between 1 and 9007199254740991),
  constraint supplier_claim_credit_reference check(supplier_credit_note_reference is null or char_length(trim(supplier_credit_note_reference)) between 1 and 160),
  constraint supplier_claim_resolution_pair check (
    (status in ('resolved','closed') and resolution_code is not null and resolved_by is not null and resolved_at is not null)
    or (status not in ('resolved','closed') and resolution_code is null and resolved_by is null and resolved_at is null)
  ),
  constraint supplier_claim_credit_evidence check (
    resolution_code <> 'supplier_credit_note_received'
    or (supplier_credit_note_reference is not null and supplier_credit_amount_minor is not null)
  )
);
create trigger supplier_claims_set_updated_at before update on public.purchase_order_supplier_claims
for each row execute function public.set_updated_at();

create index purchase_order_supplier_claims_org_status_idx
  on public.purchase_order_supplier_claims(organization_id,status,created_at desc);
create index purchase_order_supplier_claims_order_idx
  on public.purchase_order_supplier_claims(purchase_order_id,created_at desc);

create table public.purchase_order_supplier_claim_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  claim_id uuid not null,
  event_type text not null check (event_type in (
    'claim_opened','portal_link_created','supplier_response_received',
    'review_started','supplier_follow_up_requested','claim_resolved','claim_closed'
  )),
  from_status text,
  to_status text,
  actor_kind text not null check (actor_kind in ('organization','supplier','system')),
  actor_user_id uuid references auth.users(id) on delete restrict,
  note text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata)='object'),
  created_at timestamptz not null default now(),
  foreign key(claim_id,organization_id)
    references public.purchase_order_supplier_claims(id,organization_id) on delete restrict,
  constraint supplier_claim_event_note check(note is null or char_length(note)<=3000)
);
create index purchase_order_supplier_claim_events_history_idx
  on public.purchase_order_supplier_claim_events(claim_id,created_at,id);

create table public.purchase_order_supplier_claim_portal_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  claim_id uuid not null,
  token_hash char(64) not null unique,
  expires_at timestamptz not null,
  max_accesses integer not null default 50,
  access_count integer not null default 0,
  last_accessed_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key(claim_id,organization_id)
    references public.purchase_order_supplier_claims(id,organization_id) on delete restrict,
  constraint supplier_claim_token_hash check(token_hash ~ '^[0-9a-f]{64}$'),
  constraint supplier_claim_token_expiry check(expires_at>created_at and expires_at<=created_at+interval '30 days'),
  constraint supplier_claim_token_access check(max_accesses between 1 and 100 and access_count between 0 and max_accesses)
);
create index purchase_order_supplier_claim_tokens_active_idx
  on public.purchase_order_supplier_claim_portal_tokens(claim_id,expires_at desc)
  where revoked_at is null;

create table public.purchase_order_supplier_claim_responses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  claim_id uuid not null,
  portal_token_id uuid not null references public.purchase_order_supplier_claim_portal_tokens(id) on delete restrict,
  decision text not null check(decision in ('accept_claim','contest_claim','propose_resolution')),
  proposed_resolution text check(proposed_resolution is null or proposed_resolution in (
    'replacement_goods','supplier_credit_note','refund','price_correction','written_explanation'
  )),
  proposed_amount_minor bigint,
  message text,
  submitted_at timestamptz not null default now(),
  foreign key(claim_id,organization_id)
    references public.purchase_order_supplier_claims(id,organization_id) on delete restrict,
  constraint supplier_claim_response_amount check(proposed_amount_minor is null or proposed_amount_minor between 0 and 9007199254740991),
  constraint supplier_claim_response_message check(message is null or char_length(trim(message)) between 1 and 3000),
  constraint supplier_claim_response_proposal check(
    (decision='propose_resolution' and proposed_resolution is not null)
    or (decision<>'propose_resolution' and proposed_resolution is null and proposed_amount_minor is null)
  ),
  constraint supplier_claim_response_one_per_link unique(portal_token_id)
);
create index purchase_order_supplier_claim_responses_latest_idx
  on public.purchase_order_supplier_claim_responses(claim_id,submitted_at desc);

alter table public.purchase_order_supplier_claims enable row level security;
alter table public.purchase_order_supplier_claim_events enable row level security;
alter table public.purchase_order_supplier_claim_portal_tokens enable row level security;
alter table public.purchase_order_supplier_claim_responses enable row level security;

create policy supplier_claims_select_members on public.purchase_order_supplier_claims
  for select to authenticated using(public.is_org_member(organization_id));
create policy supplier_claim_events_select_members on public.purchase_order_supplier_claim_events
  for select to authenticated using(public.is_org_member(organization_id));
create policy supplier_claim_responses_select_members on public.purchase_order_supplier_claim_responses
  for select to authenticated using(public.is_org_member(organization_id));
revoke all on public.purchase_order_supplier_claims,public.purchase_order_supplier_claim_events,
  public.purchase_order_supplier_claim_portal_tokens,public.purchase_order_supplier_claim_responses
  from public,anon,authenticated,service_role;
grant select on public.purchase_order_supplier_claims,public.purchase_order_supplier_claim_events,
  public.purchase_order_supplier_claim_responses to authenticated;

create or replace function public.guard_supplier_claim_evidence_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  raise exception 'Supplier claim evidence is append-only' using errcode='55000';
end;
$$;
revoke all on function public.guard_supplier_claim_evidence_immutable() from public;
create trigger supplier_claim_events_immutable
before update or delete on public.purchase_order_supplier_claim_events
for each row execute function public.guard_supplier_claim_evidence_immutable();
create trigger supplier_claim_responses_immutable
before update or delete on public.purchase_order_supplier_claim_responses
for each row execute function public.guard_supplier_claim_evidence_immutable();

create or replace function public.open_purchase_order_supplier_claim(
  target_organization_id uuid,target_purchase_order_id uuid,target_category text,
  target_severity text,target_requested_resolution text,target_subject text,target_description text,
  target_purchase_order_line_id uuid default null,target_goods_receipt_line_id uuid default null,
  target_inspection_id uuid default null,target_affected_quantity numeric default null,
  target_requested_amount_minor bigint default null,target_response_due_at timestamptz default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare order_row public.purchase_orders%rowtype; receipt_line_row public.goods_receipt_lines%rowtype;
  inspection_row public.goods_receipt_inspections%rowtype; claim_id uuid; claim_no text;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_category is null or target_category not in ('short_delivery','damaged_goods','quality_rejection','pricing','documentation','other')
    or target_severity is null or target_severity not in ('low','normal','high','critical')
    or target_requested_resolution is null or target_requested_resolution not in ('replacement_goods','supplier_credit_note','refund','price_correction','written_explanation')
    or target_subject is null or char_length(trim(target_subject)) not between 5 and 180
    or target_description is null or char_length(trim(target_description)) not between 10 and 5000
    or (target_affected_quantity is not null and (target_affected_quantity<=0 or target_affected_quantity>1000000))
    or (target_requested_amount_minor is not null and target_requested_amount_minor not between 0 and 9007199254740991)
    or (target_response_due_at is not null and (target_response_due_at<=now() or target_response_due_at>now()+interval '90 days')) then
    raise exception 'Invalid supplier claim details' using errcode='22023';
  end if;
  select * into order_row from public.purchase_orders
    where id=target_purchase_order_id and organization_id=target_organization_id for update;
  if not found or order_row.status not in ('issued','partially_received','received') then
    raise exception 'Only an issued purchase order can have a supplier claim' using errcode='23514';
  end if;
  if target_purchase_order_line_id is not null and not exists(
    select 1 from public.purchase_order_lines l where l.id=target_purchase_order_line_id
      and l.purchase_order_id=order_row.id and l.organization_id=target_organization_id
  ) then raise exception 'Purchase order line is outside this order' using errcode='23514'; end if;
  if target_goods_receipt_line_id is not null then
    select * into receipt_line_row from public.goods_receipt_lines
      where id=target_goods_receipt_line_id and purchase_order_id=order_row.id
        and organization_id=target_organization_id;
    if not found then raise exception 'Receipt line is outside this order' using errcode='23514'; end if;
    if target_purchase_order_line_id is not null and receipt_line_row.purchase_order_line_id<>target_purchase_order_line_id then
      raise exception 'Receipt line does not match the selected order line' using errcode='23514';
    end if;
  end if;
  if target_inspection_id is not null then
    select * into inspection_row from public.goods_receipt_inspections
      where id=target_inspection_id and organization_id=target_organization_id;
    if not found or target_goods_receipt_line_id is null or inspection_row.receipt_line_id<>target_goods_receipt_line_id then
      raise exception 'Inspection is outside the selected receipt line' using errcode='23514';
    end if;
    if target_category='quality_rejection' and inspection_row.disposition<>'rejected' then
      raise exception 'A quality rejection claim must reference a rejected inspection' using errcode='23514';
    end if;
  elsif target_category='quality_rejection' then
    raise exception 'A quality rejection claim requires an inspection record' using errcode='22023';
  end if;
  if target_category='short_delivery' and target_purchase_order_line_id is null then
    raise exception 'A short delivery claim requires an order line' using errcode='22023';
  end if;
  if target_category='short_delivery' and target_affected_quantity is not null and exists(
    select 1 from public.purchase_order_lines l
    where l.id=target_purchase_order_line_id
      and target_affected_quantity>l.quantity-l.received_quantity
  ) then
    raise exception 'Claimed short quantity exceeds the unreceived order balance' using errcode='23514';
  end if;
  if target_category in ('quality_rejection','damaged_goods') and target_inspection_id is not null
    and target_affected_quantity is not null and target_affected_quantity>inspection_row.quantity then
    raise exception 'Claimed quality quantity exceeds the rejected inspection quantity' using errcode='23514';
  end if;
  claim_no:='REC-'||to_char(now(),'YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.purchase_order_supplier_claims(
    organization_id,purchase_order_id,claim_number,category,severity,requested_resolution,
    subject,description,purchase_order_line_id,goods_receipt_line_id,inspection_id,
    affected_quantity,requested_amount_minor,currency,supplier_response_due_at,created_by
  ) values(
    target_organization_id,order_row.id,claim_no,target_category,target_severity,target_requested_resolution,
    trim(target_subject),trim(target_description),target_purchase_order_line_id,target_goods_receipt_line_id,
    target_inspection_id,target_affected_quantity,target_requested_amount_minor,order_row.currency,
    target_response_due_at,auth.uid()
  ) returning id into claim_id;
  insert into public.purchase_order_supplier_claim_events(
    organization_id,claim_id,event_type,to_status,actor_kind,actor_user_id,metadata
  ) values(
    target_organization_id,claim_id,'claim_opened','open','organization',auth.uid(),
    jsonb_build_object('category',target_category,'severity',target_severity,'requested_resolution',target_requested_resolution)
  );
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.supplier_claim_opened','purchase_order_supplier_claim',claim_id,
    jsonb_build_object('purchase_order_id',order_row.id,'claim_number',claim_no,'category',target_category));
  return claim_id;
end;
$$;

create or replace function public.create_purchase_order_supplier_claim_link(
  target_organization_id uuid,target_claim_id uuid,target_valid_days integer default 14
) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare claim_row public.purchase_order_supplier_claims%rowtype; raw_token text; token_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_valid_days is null or target_valid_days not between 1 and 30 then
    raise exception 'Validity must be between 1 and 30 days' using errcode='22023';
  end if;
  select * into claim_row from public.purchase_order_supplier_claims
    where id=target_claim_id and organization_id=target_organization_id for update;
  if not found or claim_row.status not in ('open','under_review','response_received','awaiting_supplier') then
    raise exception 'Claim is not available for supplier response' using errcode='23514';
  end if;
  update public.purchase_order_supplier_claim_portal_tokens set revoked_at=now()
    where claim_id=claim_row.id and organization_id=target_organization_id and revoked_at is null;
  raw_token:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.purchase_order_supplier_claim_portal_tokens(
    organization_id,claim_id,token_hash,expires_at,max_accesses,created_by
  ) values(target_organization_id,claim_row.id,encode(public.digest(raw_token,'sha256'),'hex'),
    now()+make_interval(days=>target_valid_days),50,auth.uid()) returning id into token_id;
  update public.purchase_order_supplier_claims set status='awaiting_supplier',updated_at=now()
    where id=claim_row.id;
  insert into public.purchase_order_supplier_claim_events(
    organization_id,claim_id,event_type,from_status,to_status,actor_kind,actor_user_id,metadata
  ) values(target_organization_id,claim_row.id,'portal_link_created',claim_row.status,'awaiting_supplier',
    'organization',auth.uid(),jsonb_build_object('valid_days',target_valid_days,'max_accesses',50));
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.supplier_claim_link_created',
    'purchase_order_supplier_claim',claim_row.id,jsonb_build_object('valid_days',target_valid_days));
  return raw_token;
end;
$$;

create or replace function public.resolve_purchase_order_supplier_claim_portal(target_token_hash text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare token_row public.purchase_order_supplier_claim_portal_tokens%rowtype;
  claim_row public.purchase_order_supplier_claims%rowtype; order_row public.purchase_orders%rowtype;
  org_name text; supplier_name text; latest_response public.purchase_order_supplier_claim_responses%rowtype; already_responded boolean;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into token_row from public.purchase_order_supplier_claim_portal_tokens
    where token_hash=target_token_hash for update;
  if not found or token_row.revoked_at is not null or token_row.expires_at<=now()
    or token_row.access_count>=token_row.max_accesses then return null; end if;
  select * into claim_row from public.purchase_order_supplier_claims
    where id=token_row.claim_id and organization_id=token_row.organization_id;
  if not found or claim_row.status in ('resolved','closed') then return null; end if;
  select * into order_row from public.purchase_orders
    where id=claim_row.purchase_order_id and organization_id=claim_row.organization_id;
  select coalesce(nullif(legal_name,''),name) into org_name from public.organizations where id=claim_row.organization_id;
  select display_name into supplier_name from public.business_contacts
    where id=order_row.supplier_contact_id and organization_id=order_row.organization_id;
  select * into latest_response from public.purchase_order_supplier_claim_responses
    where claim_id=claim_row.id order by submitted_at desc limit 1;
  select exists(select 1 from public.purchase_order_supplier_claim_responses
    where portal_token_id=token_row.id) into already_responded;
  update public.purchase_order_supplier_claim_portal_tokens
    set access_count=access_count+1,last_accessed_at=now() where id=token_row.id;
  return jsonb_build_object(
    'organization_name',org_name,'supplier_name',supplier_name,
    'claim',jsonb_build_object('id',claim_row.id,'claim_number',claim_row.claim_number,
      'category',claim_row.category,'severity',claim_row.severity,'requested_resolution',claim_row.requested_resolution,
      'subject',claim_row.subject,'description',claim_row.description,'status',claim_row.status,
      'requested_amount_minor',claim_row.requested_amount_minor,'currency',claim_row.currency,
      'response_due_at',claim_row.supplier_response_due_at),
    'order',jsonb_build_object('order_number',order_row.order_number,'description',order_row.description),
    'already_responded',already_responded,
    'latest_response',case when latest_response.id is null then null else jsonb_build_object(
      'decision',latest_response.decision,'proposed_resolution',latest_response.proposed_resolution,
      'proposed_amount_minor',latest_response.proposed_amount_minor,'message',latest_response.message,
      'submitted_at',latest_response.submitted_at) end
  );
end;
$$;

create or replace function public.respond_to_purchase_order_supplier_claim(
  target_token_hash text,target_decision text,target_proposed_resolution text default null,
  target_proposed_amount_minor bigint default null,target_message text default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare token_row public.purchase_order_supplier_claim_portal_tokens%rowtype;
  claim_row public.purchase_order_supplier_claims%rowtype; response_id uuid;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$'
    or target_decision is null or target_decision not in ('accept_claim','contest_claim','propose_resolution')
    or (target_proposed_resolution is not null and target_proposed_resolution not in
      ('replacement_goods','supplier_credit_note','refund','price_correction','written_explanation'))
    or (target_decision='propose_resolution' and target_proposed_resolution is null)
    or (target_decision<>'propose_resolution' and (target_proposed_resolution is not null or target_proposed_amount_minor is not null))
    or (target_proposed_amount_minor is not null and target_proposed_amount_minor not between 0 and 9007199254740991)
    or (target_message is not null and char_length(trim(target_message)) not between 1 and 3000) then
    raise exception 'Invalid supplier claim response' using errcode='22023';
  end if;
  select * into token_row from public.purchase_order_supplier_claim_portal_tokens
    where token_hash=target_token_hash;
  if not found then raise exception 'Supplier claim link is invalid' using errcode='42501'; end if;
  select * into claim_row from public.purchase_order_supplier_claims
    where id=token_row.claim_id and organization_id=token_row.organization_id for update;
  if not found or claim_row.status not in ('awaiting_supplier','open','under_review') then
    raise exception 'Supplier claim is no longer open for response' using errcode='23514';
  end if;
  select * into token_row from public.purchase_order_supplier_claim_portal_tokens where id=token_row.id for update;
  if not found or token_row.revoked_at is not null or token_row.expires_at<=now()
    or token_row.access_count>=token_row.max_accesses then
    raise exception 'Supplier claim link has expired or been revoked' using errcode='42501';
  end if;
  if exists(select 1 from public.purchase_order_supplier_claim_responses where portal_token_id=token_row.id) then
    raise exception 'A response has already been submitted for this link' using errcode='23514';
  end if;
  insert into public.purchase_order_supplier_claim_responses(
    organization_id,claim_id,portal_token_id,decision,proposed_resolution,proposed_amount_minor,message
  ) values(token_row.organization_id,claim_row.id,token_row.id,target_decision,
    target_proposed_resolution,target_proposed_amount_minor,nullif(trim(target_message),'')) returning id into response_id;
  update public.purchase_order_supplier_claims set status='response_received',updated_at=now() where id=claim_row.id;
  insert into public.purchase_order_supplier_claim_events(
    organization_id,claim_id,event_type,from_status,to_status,actor_kind,metadata
  ) values(token_row.organization_id,claim_row.id,'supplier_response_received',claim_row.status,'response_received',
    'supplier',jsonb_build_object('decision',target_decision,'has_message',target_message is not null,
      'proposed_resolution',target_proposed_resolution));
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(token_row.organization_id,null,'procurement.supplier_claim_response_received',
    'purchase_order_supplier_claim',claim_row.id,jsonb_build_object('response_id',response_id,'decision',target_decision));
  return response_id;
end;
$$;

create or replace function public.review_purchase_order_supplier_claim(
  target_organization_id uuid,target_claim_id uuid,target_action text,target_note text default null,
  target_resolution_code text default null,target_credit_note_reference text default null,
  target_credit_amount_minor bigint default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare claim_row public.purchase_order_supplier_claims%rowtype; event_id uuid;
  clean_note text:=nullif(trim(target_note),''); next_status text;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_action is null or target_action not in ('start_review','request_follow_up','resolve','close')
    or (clean_note is not null and char_length(clean_note)>3000)
    or (target_action in ('request_follow_up','resolve') and char_length(coalesce(clean_note,''))<5)
    or (target_action='resolve' and (target_resolution_code is null or target_resolution_code not in (
      'replacement_received','supplier_credit_note_received','refund_received',
      'price_correction_confirmed','explanation_accepted','claim_rejected','no_action'
    )))
    or (target_action<>'resolve' and (target_resolution_code is not null or target_credit_note_reference is not null or target_credit_amount_minor is not null))
    or (target_credit_note_reference is not null and char_length(trim(target_credit_note_reference)) not between 1 and 160)
    or (target_credit_amount_minor is not null and target_credit_amount_minor not between 1 and 9007199254740991) then
    raise exception 'Invalid supplier claim review' using errcode='22023';
  end if;
  select * into claim_row from public.purchase_order_supplier_claims
    where id=target_claim_id and organization_id=target_organization_id for update;
  if not found or claim_row.status='closed' then
    raise exception 'Supplier claim is not available for review' using errcode='23514';
  end if;
  if target_action='close' and claim_row.status<>'resolved' then
    raise exception 'Only a resolved claim can be closed' using errcode='23514';
  end if;
  if target_action='resolve' and claim_row.status='resolved' then
    raise exception 'Supplier claim is already resolved' using errcode='23514';
  end if;
  if target_action='start_review' then next_status:='under_review';
  elsif target_action='request_follow_up' then next_status:='awaiting_supplier';
  elsif target_action='resolve' then next_status:='resolved';
  else next_status:='closed';
  end if;
  if target_action='resolve' and target_resolution_code='supplier_credit_note_received'
    and (target_credit_note_reference is null or target_credit_amount_minor is null) then
    raise exception 'A received supplier credit note requires its reference and amount' using errcode='22023';
  end if;
  if target_action='resolve' and target_resolution_code<>'supplier_credit_note_received'
    and (target_credit_note_reference is not null or target_credit_amount_minor is not null) then
    raise exception 'Credit note evidence must match a supplier credit note resolution' using errcode='22023';
  end if;
  update public.purchase_order_supplier_claims set
    status=next_status,updated_at=now(),
    resolution_code=case when target_action='resolve' then target_resolution_code else resolution_code end,
    resolution_note=case when target_action='resolve' then clean_note else resolution_note end,
    supplier_credit_note_reference=case when target_action='resolve' then nullif(trim(target_credit_note_reference),'') else supplier_credit_note_reference end,
    supplier_credit_amount_minor=case when target_action='resolve' then target_credit_amount_minor else supplier_credit_amount_minor end,
    resolved_by=case when target_action='resolve' then auth.uid() else resolved_by end,
    resolved_at=case when target_action='resolve' then now() else resolved_at end
  where id=claim_row.id;
  insert into public.purchase_order_supplier_claim_events(
    organization_id,claim_id,event_type,from_status,to_status,actor_kind,actor_user_id,note,metadata
  ) values(target_organization_id,claim_row.id,
    case target_action when 'start_review' then 'review_started' when 'request_follow_up' then 'supplier_follow_up_requested'
      when 'resolve' then 'claim_resolved' else 'claim_closed' end,
    claim_row.status,next_status,'organization',auth.uid(),clean_note,
    jsonb_build_object('resolution_code',target_resolution_code,
      'credit_note_reference_present',target_credit_note_reference is not null,
      'credit_amount_recorded',target_credit_amount_minor is not null));
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.supplier_claim_reviewed',
    'purchase_order_supplier_claim',claim_row.id,jsonb_build_object('action',target_action,'status',next_status));
  return claim_row.id;
end;
$$;

revoke all on function public.open_purchase_order_supplier_claim(uuid,uuid,text,text,text,text,text,uuid,uuid,uuid,numeric,bigint,timestamptz) from public,anon;
revoke all on function public.create_purchase_order_supplier_claim_link(uuid,uuid,integer) from public,anon;
revoke all on function public.resolve_purchase_order_supplier_claim_portal(text) from public,anon,authenticated;
revoke all on function public.respond_to_purchase_order_supplier_claim(text,text,text,bigint,text) from public,anon,authenticated;
revoke all on function public.review_purchase_order_supplier_claim(uuid,uuid,text,text,text,text,bigint) from public,anon;
grant execute on function public.open_purchase_order_supplier_claim(uuid,uuid,text,text,text,text,text,uuid,uuid,uuid,numeric,bigint,timestamptz) to authenticated;
grant execute on function public.create_purchase_order_supplier_claim_link(uuid,uuid,integer) to authenticated;
grant execute on function public.resolve_purchase_order_supplier_claim_portal(text) to service_role;
grant execute on function public.respond_to_purchase_order_supplier_claim(text,text,text,bigint,text) to service_role;
grant execute on function public.review_purchase_order_supplier_claim(uuid,uuid,text,text,text,text,bigint) to authenticated;
