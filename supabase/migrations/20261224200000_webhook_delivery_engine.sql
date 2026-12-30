-- Durable webhook outbox, per-endpoint delivery leases and form-response event capture.
alter table public.organization_webhook_deliveries
  add column if not exists event_id uuid not null default gen_random_uuid(),
  add column if not exists locked_until timestamptz,
  add column if not exists response_excerpt text;

alter table public.organization_webhook_deliveries
  drop constraint if exists organization_webhook_deliveries_status_check;
alter table public.organization_webhook_deliveries
  add constraint organization_webhook_deliveries_status_check
  check (status in ('pending','processing','delivered','failed','abandoned'));

create index if not exists organization_webhook_deliveries_claim_idx
  on public.organization_webhook_deliveries(next_attempt_at, created_at)
  where status in ('pending','processing');

create or replace function public.claim_due_webhook_deliveries(p_limit integer default 10)
returns table(id uuid,event_id uuid,organization_id uuid,endpoint_id uuid,event_type text,payload jsonb,attempt_count integer)
language plpgsql security definer set search_path = pg_catalog, public
as $function$
begin
  if p_limit < 1 or p_limit > 25 then raise exception 'Invalid batch size' using errcode='22023'; end if;
  return query
  with due as (
    select d.id from public.organization_webhook_deliveries d
    join public.organization_webhook_endpoints e on e.id=d.endpoint_id
    where ((d.status='pending' and d.next_attempt_at<=now())
      or (d.status='processing' and d.locked_until<now())) and e.is_active
    order by d.next_attempt_at,d.created_at
    for update of d skip locked limit p_limit
  )
  update public.organization_webhook_deliveries d
    set status='processing',attempt_count=d.attempt_count+1,locked_until=now()+interval '2 minutes'
  from due where d.id=due.id
  returning d.id,d.event_id,d.organization_id,d.endpoint_id,d.event_type,d.payload,d.attempt_count;
end;
$function$;

create or replace function public.finish_webhook_delivery(
  p_delivery_id uuid,p_success boolean,p_status_code integer default null,
  p_response_excerpt text default null,p_error text default null
) returns text language plpgsql security definer set search_path = pg_catalog,public
as $function$
declare v_attempt integer; v_status text; v_delay integer;
begin
  select attempt_count into v_attempt from public.organization_webhook_deliveries
    where id=p_delivery_id and status='processing' for update;
  if not found then return 'not_processing'; end if;
  if p_success then
    update public.organization_webhook_deliveries set status='delivered',delivered_at=now(),
      last_status_code=p_status_code,response_excerpt=left(coalesce(p_response_excerpt,''),2000),
      last_error=null,locked_until=null where id=p_delivery_id;
    return 'delivered';
  end if;
  if v_attempt>=8 then v_status:='failed'; v_delay:=0;
  else
    v_status:='pending';
    v_delay:=case v_attempt when 1 then 5 when 2 then 300 when 3 then 1800
      when 4 then 7200 when 5 then 18000 when 6 then 36000 else 36000 end;
  end if;
  update public.organization_webhook_deliveries set status=v_status,
    next_attempt_at=case when v_status='pending' then now()+make_interval(secs=>v_delay) else next_attempt_at end,
    last_status_code=p_status_code,response_excerpt=left(coalesce(p_response_excerpt,''),2000),
    last_error=left(coalesce(p_error,''),500),locked_until=null where id=p_delivery_id;
  return v_status;
end;
$function$;

revoke all on function public.claim_due_webhook_deliveries(integer) from public,anon,authenticated;
revoke all on function public.finish_webhook_delivery(uuid,boolean,integer,text,text) from public,anon,authenticated;
grant execute on function public.claim_due_webhook_deliveries(integer) to service_role;
grant execute on function public.finish_webhook_delivery(uuid,boolean,integer,text,text) to service_role;

create or replace function public.enqueue_form_response_webhooks()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_org_id uuid; v_form_title text; v_event_id uuid:=gen_random_uuid(); v_payload jsonb;
begin
  select f.organization_id,f.title into v_org_id,v_form_title
    from public.organization_forms f where f.id=new.form_id;
  if v_org_id is null then return new; end if;
  v_payload:=jsonb_build_object('id',v_event_id,'type','form.response.created','created_at',new.submitted_at,
    'data',jsonb_build_object('submission_id',new.id,'form_id',new.form_id,
      'form_title',v_form_title,'submitted_at',new.submitted_at));
  insert into public.organization_webhook_deliveries(event_id,organization_id,endpoint_id,event_type,payload,status,next_attempt_at)
  select v_event_id,e.organization_id,e.id,'form.response.created',v_payload,'pending',now()
    from public.organization_webhook_endpoints e where e.organization_id=v_org_id and e.is_active
      and 'form.response.created'=any(e.subscribed_events);
  return new;
end;
$function$;
drop trigger if exists organization_form_response_webhook_outbox on public.organization_form_submissions;
create trigger organization_form_response_webhook_outbox after insert on public.organization_form_submissions
for each row execute function public.enqueue_form_response_webhooks();
revoke all on function public.enqueue_form_response_webhooks() from public,anon,authenticated;
