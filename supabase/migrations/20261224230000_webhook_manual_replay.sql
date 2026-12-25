-- Safe manual replay: keep each delivery's previous attempt cycles intact.
alter table public.organization_webhook_deliveries
  add column if not exists attempt_cycle integer not null default 1
    check (attempt_cycle between 1 and 1000);

alter table public.organization_webhook_delivery_attempts
  add column if not exists attempt_cycle integer not null default 1
    check (attempt_cycle between 1 and 1000);

alter table public.organization_webhook_delivery_attempts
  drop constraint if exists organization_webhook_delivery_attempts_delivery_id_attempt_number_key;
create unique index if not exists organization_webhook_attempts_cycle_unique
  on public.organization_webhook_delivery_attempts(delivery_id, attempt_cycle, attempt_number);

drop function if exists public.claim_due_webhook_deliveries(integer);
create function public.claim_due_webhook_deliveries(p_limit integer default 10)
returns table(id uuid,event_id uuid,organization_id uuid,endpoint_id uuid,event_type text,payload jsonb,attempt_count integer,attempt_cycle integer)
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
  returning d.id,d.event_id,d.organization_id,d.endpoint_id,d.event_type,d.payload,d.attempt_count,d.attempt_cycle;
end;
$function$;
revoke all on function public.claim_due_webhook_deliveries(integer) from public,anon,authenticated;
grant execute on function public.claim_due_webhook_deliveries(integer) to service_role;

create or replace function public.replay_organization_webhook_delivery(
  p_organization_id uuid,p_delivery_id uuid
) returns boolean
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_delivery public.organization_webhook_deliveries%rowtype;
begin
  if auth.uid() is null or not exists(
    select 1 from public.organization_memberships m
    where m.organization_id=p_organization_id and m.user_id=auth.uid()
      and m.status='active' and m.role in ('owner','admin')
  ) then raise exception 'Not allowed' using errcode='42501'; end if;

  select d.* into v_delivery
  from public.organization_webhook_deliveries d
  join public.organization_webhook_endpoints e
    on e.id=d.endpoint_id and e.organization_id=d.organization_id and e.is_active
  where d.id=p_delivery_id and d.organization_id=p_organization_id
  for update of d;

  if not found or v_delivery.status <> 'failed' then return false; end if;
  if v_delivery.attempt_cycle >= 1000 then
    raise exception 'Replay cycle limit reached' using errcode='22023';
  end if;

  update public.organization_webhook_deliveries
  set status='pending',attempt_count=0,attempt_cycle=attempt_cycle+1,
      next_attempt_at=now(),locked_until=null,last_status_code=null,
      last_error=null,response_excerpt=null,delivered_at=null
  where id=p_delivery_id and organization_id=p_organization_id;
  return found;
end;
$function$;

revoke all on function public.replay_organization_webhook_delivery(uuid,uuid) from public,anon;
grant execute on function public.replay_organization_webhook_delivery(uuid,uuid) to authenticated;

-- Include the replay cycle in the customer-visible attempt history.
create or replace function public.list_organization_webhook_deliveries(
  p_organization_id uuid,p_endpoint_id uuid default null,p_limit integer default 50
) returns table(
  id uuid,event_id uuid,endpoint_id uuid,event_type text,status text,attempt_count integer,
  next_attempt_at timestamptz,last_status_code integer,last_error text,created_at timestamptz,
  delivered_at timestamptz,attempts jsonb
)
language plpgsql security definer set search_path=pg_catalog,public
as $function$
begin
  if auth.uid() is null or not exists(select 1 from public.organization_memberships m
    where m.organization_id=p_organization_id and m.user_id=auth.uid()
      and m.status='active' and m.role in ('owner','admin')) then
    raise exception 'Not allowed' using errcode='42501';
  end if;
  if p_limit<1 or p_limit>100 then raise exception 'Invalid limit' using errcode='22023'; end if;
  return query
    select d.id,d.event_id,d.endpoint_id,d.event_type,d.status,d.attempt_count,
      d.next_attempt_at,d.last_status_code,d.last_error,d.created_at,d.delivered_at,
      coalesce((select jsonb_agg(jsonb_build_object(
        'attempt_cycle',a.attempt_cycle,'attempt_number',a.attempt_number,
        'status_code',a.status_code,'response_excerpt',a.response_excerpt,
        'error_message',a.error_message,'started_at',a.started_at,
        'finished_at',a.finished_at,'duration_ms',a.duration_ms
      ) order by a.attempt_cycle desc,a.attempt_number desc)
      from public.organization_webhook_delivery_attempts a where a.delivery_id=d.id),'[]'::jsonb)
    from public.organization_webhook_deliveries d
    where d.organization_id=p_organization_id
      and (p_endpoint_id is null or d.endpoint_id=p_endpoint_id)
    order by d.created_at desc limit p_limit;
end;
$function$;
revoke all on function public.list_organization_webhook_deliveries(uuid,uuid,integer) from public;
grant execute on function public.list_organization_webhook_deliveries(uuid,uuid,integer) to authenticated;
