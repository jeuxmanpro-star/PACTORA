-- Immutable security telemetry and supervisor-operated incident workflow.
create table public.platform_security_events (
 id uuid primary key default gen_random_uuid(),
 event_code text not null check(event_code ~ '^[a-z][a-z0-9_.-]{2,79}$'),
 severity text not null check(severity in ('critical','high','warning','info')),
 actor_user_id uuid references auth.users(id) on delete set null,
 target_user_id uuid references auth.users(id) on delete set null,
 organization_id uuid references public.organizations(id) on delete set null,
 document_id uuid references public.organization_verification_documents(id) on delete set null,
 source_table text not null,
 source_event_id uuid not null,
 metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 occurred_at timestamptz not null,
 created_at timestamptz not null default now(),
 unique(source_table,source_event_id)
);
create index platform_security_events_occurred_idx on public.platform_security_events(occurred_at desc,id desc);
create index platform_security_events_severity_idx on public.platform_security_events(severity,occurred_at desc,id desc);
create index platform_security_events_document_idx on public.platform_security_events(document_id,occurred_at desc) where document_id is not null;
alter table public.platform_security_events enable row level security;
revoke all on public.platform_security_events from public,anon,authenticated;
grant select,insert on public.platform_security_events to service_role;

create table public.platform_security_event_updates (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.platform_security_events(id) on delete restrict,
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 action text not null check(action in ('acknowledged','resolved','reopened')),
 reason text not null check(length(btrim(reason)) between 12 and 500),
 created_at timestamptz not null default now()
);
create index platform_security_event_updates_latest_idx on public.platform_security_event_updates(event_id,created_at desc,id desc);
alter table public.platform_security_event_updates enable row level security;
revoke all on public.platform_security_event_updates from public,anon,authenticated;
grant select,insert on public.platform_security_event_updates to service_role;

create or replace function public.prevent_platform_security_ledger_mutation()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin raise exception 'Platform security ledger is append-only' using errcode='55000'; end;
$$;
create trigger platform_security_events_immutable before update or delete on public.platform_security_events for each row execute function public.prevent_platform_security_ledger_mutation();
create trigger platform_security_updates_immutable before update or delete on public.platform_security_event_updates for each row execute function public.prevent_platform_security_ledger_mutation();

create or replace function public.capture_governance_security_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare event_severity text;
begin
 event_severity:=case new.event_type when 'supervisor_granted' then 'critical' when 'supervisor_revoked' then 'critical' when 'reviewer_deactivated' then 'high' else 'info' end;
 insert into public.platform_security_events(event_code,severity,actor_user_id,target_user_id,source_table,source_event_id,metadata,occurred_at)
 values('trust.'||new.event_type,event_severity,new.actor_user_id,new.target_user_id,'platform_verification_governance_events',new.id,jsonb_build_object('event_type',new.event_type),new.created_at)
 on conflict(source_table,source_event_id) do nothing;
 return new;
end;
$$;
create trigger platform_security_capture_governance after insert on public.platform_verification_governance_events for each row execute function public.capture_governance_security_event();

create or replace function public.capture_assignment_security_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare event_severity text;
begin
 event_severity:=case new.event_type when 'reassigned' then 'high' when 'released' then 'warning' else 'info' end;
 insert into public.platform_security_events(event_code,severity,actor_user_id,organization_id,document_id,source_table,source_event_id,metadata,occurred_at)
 values('trust.assignment.'||new.event_type,event_severity,new.actor_user_id,new.organization_id,new.document_id,'organization_verification_review_assignment_events',new.id,jsonb_build_object('event_type',new.event_type),new.created_at)
 on conflict(source_table,source_event_id) do nothing;
 return new;
end;
$$;
create trigger platform_security_capture_assignment after insert on public.organization_verification_review_assignment_events for each row execute function public.capture_assignment_security_event();

create or replace function public.update_platform_security_event(target_supervisor_user_id uuid,target_event_id uuid,target_action text,target_reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare latest_action text; clean_reason text:=btrim(coalesce(target_reason,'')); new_id uuid;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Trusted supervisor workflow required' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_supervisor_user_id and active=true) then raise exception 'Active platform supervisor required' using errcode='42501'; end if;
 if target_action not in ('acknowledged','resolved','reopened') or length(clean_reason)<12 or length(clean_reason)>500 then raise exception 'Invalid incident update' using errcode='22023'; end if;
 perform 1 from public.platform_security_events where id=target_event_id for update;
 if not found then raise exception 'Security event not found' using errcode='P0002'; end if;
 select action into latest_action from public.platform_security_event_updates where event_id=target_event_id order by created_at desc,id desc limit 1;
 if target_action='reopened' and latest_action is distinct from 'resolved' then raise exception 'Only a resolved event can be reopened' using errcode='55000'; end if;
 if target_action='acknowledged' and latest_action in ('resolved','acknowledged') then raise exception 'Event is already acknowledged or resolved' using errcode='55000'; end if;
 if target_action='resolved' and latest_action='resolved' then raise exception 'Event is already resolved' using errcode='55000'; end if;
 insert into public.platform_security_event_updates(event_id,actor_user_id,action,reason) values(target_event_id,target_supervisor_user_id,target_action,clean_reason) returning id into new_id;
 return new_id;
end;
$fn$;
revoke all on function public.update_platform_security_event(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.update_platform_security_event(uuid,uuid,text,text) to service_role;

create or replace function public.get_platform_security_center_snapshot(
 target_supervisor_user_id uuid,target_from timestamptz default now()-interval '30 days',
 target_to timestamptz default now(),target_severity text default null,target_page integer default 1,target_page_size integer default 25
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare result jsonb; total_count integer; clean_page integer:=greatest(1,coalesce(target_page,1)); clean_size integer:=least(50,greatest(10,coalesce(target_page_size,25)));
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Trusted supervisor workflow required' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_supervisor_user_id and active=true) then raise exception 'Active platform supervisor required' using errcode='42501'; end if;
 if target_from is null or target_to is null or target_from>=target_to or target_to>now()+interval '5 minutes' or target_from<target_to-interval '90 days' then raise exception 'Security query window must be within 90 days' using errcode='22023'; end if;
 if target_severity is not null and target_severity not in ('critical','high','warning','info') then raise exception 'Invalid severity filter' using errcode='22023'; end if;
 if target_page is null or target_page<1 or target_page>500 then raise exception 'Page must be between 1 and 500' using errcode='22023'; end if;
 select count(*)::integer into total_count from public.platform_security_events e where e.occurred_at>=target_from and e.occurred_at<=target_to and (target_severity is null or e.severity=target_severity);
 with filtered as (
  select e.*,u.action as resolution_status,u.reason as resolution_reason from public.platform_security_events e
  left join lateral(select action,reason from public.platform_security_event_updates x where x.event_id=e.id order by x.created_at desc,x.id desc limit 1) u on true
  where e.occurred_at>=target_from and e.occurred_at<=target_to and (target_severity is null or e.severity=target_severity)
  order by e.occurred_at desc,e.id desc offset (clean_page-1)*clean_size limit clean_size
 ), page_json as (
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'event_code',event_code,'severity',severity,'actor_user_id',actor_user_id,'target_user_id',target_user_id,'organization_id',organization_id,'document_id',document_id,'occurred_at',occurred_at,'metadata',metadata,'resolution_status',coalesce(resolution_status,'open'),'resolution_reason',resolution_reason) order by occurred_at desc,id desc),'[]'::jsonb) events from filtered
 ), severity_counts as (
  select jsonb_build_object('critical',count(*) filter(where severity='critical'),'high',count(*) filter(where severity='high'),'warning',count(*) filter(where severity='warning'),'info',count(*) filter(where severity='info')) counts
  from public.platform_security_events where occurred_at>=target_from and occurred_at<=target_to
 ), signals as (
  select coalesce(jsonb_agg(jsonb_build_object('code',code,'severity',severity,'count',count,'description',description)),'[]'::jsonb) items from (
   select 'reassignment_burst'::text code,'high'::text severity,count(*)::integer count,'Au moins trois réattributions sur 24 heures'::text description from public.platform_security_events where event_code='trust.assignment.reassigned' and occurred_at>=now()-interval '24 hours' having count(*)>=3
   union all select 'privilege_change_burst','critical',count(*)::integer,'Au moins trois changements de privilèges sur 24 heures' from public.platform_security_events where event_code in ('trust.supervisor_granted','trust.supervisor_revoked') and occurred_at>=now()-interval '24 hours' having count(*)>=3
   union all select 'critical_sla_backlog','high',count(*)::integer,'Dossiers actifs en retard de plus de 24 heures' from public.organization_verification_review_assignments where status='active' and due_at<now()-interval '24 hours' having count(*)>=1
  ) q
 )
 select jsonb_build_object('generated_at',now(),'total',total_count,'page',clean_page,'page_size',clean_size,'pages',greatest(1,ceil(total_count::numeric/clean_size)::integer),'counts',severity_counts.counts,'signals',signals.items,'events',page_json.events) into result from page_json,severity_counts,signals;
 return result;
end;
$fn$;
revoke all on function public.get_platform_security_center_snapshot(uuid,timestamptz,timestamptz,text,integer,integer) from public,anon,authenticated;
grant execute on function public.get_platform_security_center_snapshot(uuid,timestamptz,timestamptz,text,integer,integer) to service_role;
