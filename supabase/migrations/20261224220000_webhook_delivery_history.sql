-- Per-attempt audit trail for customer-visible webhook diagnostics.
create table if not exists public.organization_webhook_delivery_attempts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  delivery_id uuid not null references public.organization_webhook_deliveries(id) on delete cascade,
  attempt_number integer not null check (attempt_number between 1 and 20),
  status_code integer,
  response_excerpt text not null default '',
  error_message text,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  created_at timestamptz not null default now(),
  unique(delivery_id,attempt_number)
);
create index if not exists organization_webhook_attempts_org_date_idx
  on public.organization_webhook_delivery_attempts(organization_id,created_at desc);
alter table public.organization_webhook_delivery_attempts enable row level security;
revoke all on public.organization_webhook_delivery_attempts from public,anon,authenticated;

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
        'attempt_number',a.attempt_number,'status_code',a.status_code,
        'response_excerpt',a.response_excerpt,'error_message',a.error_message,
        'started_at',a.started_at,'finished_at',a.finished_at,'duration_ms',a.duration_ms
      ) order by a.attempt_number desc)
      from public.organization_webhook_delivery_attempts a where a.delivery_id=d.id),'[]'::jsonb)
    from public.organization_webhook_deliveries d
    where d.organization_id=p_organization_id
      and (p_endpoint_id is null or d.endpoint_id=p_endpoint_id)
    order by d.created_at desc limit p_limit;
end;
$function$;
revoke all on function public.list_organization_webhook_deliveries(uuid,uuid,integer) from public, anon;
grant execute on function public.list_organization_webhook_deliveries(uuid,uuid,integer) to authenticated;
