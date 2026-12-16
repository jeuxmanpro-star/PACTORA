-- Internal review workflow for immutable supplier responses.
-- Supplier-submitted evidence stays append-only; internal decisions are stored separately.
create table public.purchase_order_supplier_response_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  purchase_order_id uuid not null,
  supplier_response_id uuid not null references public.purchase_order_supplier_responses(id) on delete restrict,
  review_status text not null check (review_status in ('acknowledged','follow_up_required','closed')),
  note text,
  reviewed_by uuid not null references auth.users(id) on delete restrict,
  reviewed_at timestamptz not null default now(),
  foreign key (purchase_order_id, organization_id)
    references public.purchase_orders(id, organization_id) on delete restrict,
  constraint supplier_response_review_note_length
    check (note is null or char_length(note) between 1 and 1000)
);
create index purchase_order_supplier_response_reviews_latest_idx
  on public.purchase_order_supplier_response_reviews(supplier_response_id, reviewed_at desc, id desc);

alter table public.purchase_order_supplier_response_reviews enable row level security;
revoke all on public.purchase_order_supplier_response_reviews from public, anon, authenticated, service_role;

create or replace function public.guard_purchase_order_supplier_response_review_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Supplier response review history is append-only' using errcode = '55000';
end;
$$;
revoke all on function public.guard_purchase_order_supplier_response_review_immutable() from public;
create trigger purchase_order_supplier_response_reviews_immutable
before update or delete on public.purchase_order_supplier_response_reviews
for each row execute function public.guard_purchase_order_supplier_response_review_immutable();

create or replace function public.review_purchase_order_supplier_response(
  target_organization_id uuid,
  target_purchase_order_id uuid,
  target_response_id uuid,
  target_review_status text,
  target_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  order_row public.purchase_orders%rowtype;
  response_row public.purchase_order_supplier_responses%rowtype;
  review_id uuid;
  clean_note text := nullif(trim(target_note), '');
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode = '42501';
  end if;
  if target_review_status is null
     or target_review_status not in ('acknowledged','follow_up_required','closed')
     or (clean_note is not null and char_length(clean_note) > 1000)
     or (target_review_status = 'follow_up_required' and char_length(coalesce(clean_note,'')) < 5) then
    raise exception 'Invalid supplier response review' using errcode = '22023';
  end if;

  -- Keep the same order -> response lock order used by supplier response submission.
  select * into order_row
  from public.purchase_orders
  where id = target_purchase_order_id
    and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Purchase order is unavailable' using errcode = 'P0002';
  end if;

  select * into response_row
  from public.purchase_order_supplier_responses
  where id = target_response_id
    and purchase_order_id = target_purchase_order_id
    and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Supplier response is unavailable' using errcode = 'P0002';
  end if;

  insert into public.purchase_order_supplier_response_reviews(
    organization_id, purchase_order_id, supplier_response_id,
    review_status, note, reviewed_by
  ) values (
    target_organization_id, target_purchase_order_id, target_response_id,
    target_review_status, clean_note, auth.uid()
  ) returning id into review_id;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'procurement.supplier_response_reviewed',
    'purchase_order_supplier_response', target_response_id,
    jsonb_build_object('review_id', review_id, 'review_status', target_review_status,
      'has_note', clean_note is not null)
  );
  return review_id;
end;
$$;

create or replace function public.list_purchase_order_supplier_responses(target_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare result jsonb;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'purchase_order_id', r.purchase_order_id,
    'order_number', po.order_number,
    'supplier_name', c.display_name,
    'decision', r.decision,
    'message', r.message,
    'proposed_delivery_date', r.proposed_delivery_date,
    'submitted_at', r.submitted_at,
    'review', case when rv.id is null then null else jsonb_build_object(
      'id', rv.id, 'status', rv.review_status, 'note', rv.note,
      'reviewed_at', rv.reviewed_at, 'reviewed_by', rv.reviewed_by
    ) end
  ) order by r.submitted_at desc), '[]'::jsonb)
  into result
  from (
    select *
    from public.purchase_order_supplier_responses
    where organization_id = target_organization_id
    order by submitted_at desc
    limit 100
  ) r
  join public.purchase_orders po
    on po.id = r.purchase_order_id and po.organization_id = r.organization_id
  join public.business_contacts c
    on c.id = po.supplier_contact_id and c.organization_id = po.organization_id
  left join lateral (
    select id, review_status, note, reviewed_at, reviewed_by
    from public.purchase_order_supplier_response_reviews
    where supplier_response_id = r.id
      and organization_id = r.organization_id
    order by reviewed_at desc, id desc
    limit 1
  ) rv on true;

  return result;
end;
$$;

revoke all on function public.review_purchase_order_supplier_response(uuid,uuid,uuid,text,text) from public, anon;
revoke all on function public.list_purchase_order_supplier_responses(uuid) from public, anon;
grant execute on function public.review_purchase_order_supplier_response(uuid,uuid,uuid,text,text) to authenticated;
grant execute on function public.list_purchase_order_supplier_responses(uuid) to authenticated;
