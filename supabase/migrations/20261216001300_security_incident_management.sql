-- Supervisor-operated security incident lifecycle. No background worker or external alerting is implied.
create table public.platform_security_incidents (
 id uuid primary key default gen_random_uuid(),
 incident_number bigint generated always as identity unique,
 title text not null check(length(btrim(title)) between 8 and 120),
 summary text not null check(length(btrim(summary)) between 20 and 2000),
 severity text not null check(severity in ('critical','high','warning','info')),
 status text not null default 'open' check(status in ('open','triaged','investigating','contained','resolved','closed')),
 organization_id uuid references public.organizations(id) on delete set null,
 owner_user_id uuid not null references auth.users(id) on delete restrict,
 created_by uuid not null references auth.users(id) on delete restrict,
 sla_due_at timestamptz not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 resolved_at timestamptz,
 closed_at timestamptz
);
create index platform_security_incidents_queue_idx on public.platform_security_incidents(status,severity,sla_due_at,created_at desc,id desc);
create index platform_security_incidents_owner_idx on public.platform_security_incidents(owner_user_id,status,sla_due_at);
alter table public.platform_security_incidents enable row level security;
revoke all on public.platform_security_incidents from public,anon,authenticated;
grant select,insert,update on public.platform_security_incidents to service_role;

create table public.platform_security_incident_events (
 id uuid primary key default gen_random_uuid(),
 incident_id uuid not null references public.platform_security_incidents(id) on delete restrict,
 security_event_id uuid not null references public.platform_security_events(id) on delete restrict,
 linked_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique(incident_id,security_event_id),
 unique(security_event_id)
);
create index platform_security_incident_events_incident_idx on public.platform_security_incident_events(incident_id,created_at,id);
alter table public.platform_security_incident_events enable row level security;
revoke all on public.platform_security_incident_events from public,anon,authenticated;
grant select,insert on public.platform_security_incident_events to service_role;

create table public.platform_security_incident_evidence (
 id uuid primary key default gen_random_uuid(),
 incident_id uuid not null references public.platform_security_incidents(id) on delete restrict,
 document_id uuid not null references public.organization_verification_documents(id) on delete restrict,
 linked_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique(incident_id,document_id)
);
create index platform_security_incident_evidence_incident_idx on public.platform_security_incident_evidence(incident_id,created_at desc);
alter table public.platform_security_incident_evidence enable row level security;
revoke all on public.platform_security_incident_evidence from public,anon,authenticated;
grant select,insert on public.platform_security_incident_evidence to service_role;

create table public.platform_security_incident_timeline (
 id uuid primary key default gen_random_uuid(),
 incident_id uuid not null references public.platform_security_incidents(id) on delete restrict,
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 event_type text not null check(event_type in ('created','status_changed','assigned','note_added','security_event_linked','evidence_linked','sla_recalculated')),
 previous_value text,
 new_value text,
 note text check(note is null or length(btrim(note)) between 12 and 2000),
 metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 created_at timestamptz not null default now()
);
create index platform_security_incident_timeline_idx on public.platform_security_incident_timeline(incident_id,created_at desc,id desc);
alter table public.platform_security_incident_timeline enable row level security;
revoke all on public.platform_security_incident_timeline from public,anon,authenticated;
grant select,insert on public.platform_security_incident_timeline to service_role;

create or replace function public.prevent_platform_security_incident_mutation()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin raise exception 'Security incident evidence is append-only' using errcode='55000'; end;
$$;
create trigger platform_security_incident_events_immutable before update or delete on public.platform_security_incident_events for each row execute function public.prevent_platform_security_incident_mutation();
create trigger platform_security_incident_evidence_immutable before update or delete on public.platform_security_incident_evidence for each row execute function public.prevent_platform_security_incident_mutation();
create trigger platform_security_incident_timeline_immutable before update or delete on public.platform_security_incident_timeline for each row execute function public.prevent_platform_security_incident_mutation();

create or replace function public.create_platform_security_incident(
 target_supervisor_user_id uuid,target_security_event_id uuid,target_title text,target_summary text
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare source_event public.platform_security_events%rowtype; existing_id uuid; new_incident_id uuid; clean_title text:=btrim(coalesce(target_title,'')); clean_summary text:=btrim(coalesce(target_summary,''));
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Trusted supervisor workflow required' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_supervisor_user_id and active=true) then raise exception 'Active platform supervisor required' using errcode='42501'; end if;
 if length(clean_title)<8 or length(clean_title)>120 or length(clean_summary)<20 or length(clean_summary)>2000 then raise exception 'Incident title or summary is invalid' using errcode='22023'; end if;
 select * into source_event from public.platform_security_events where id=target_security_event_id for update;
 if not found then raise exception 'Security event not found' using errcode='P0002'; end if;
 select incident_id into existing_id from public.platform_security_incident_events where security_event_id=target_security_event_id;
 if existing_id is not null then return existing_id; end if;
 insert into public.platform_security_incidents(title,summary,severity,organization_id,owner_user_id,created_by,sla_due_at)
 values(clean_title,clean_summary,source_event.severity,source_event.organization_id,target_supervisor_user_id,target_supervisor_user_id,
  now()+case source_event.severity when 'critical' then interval '4 hours' when 'high' then interval '24 hours' when 'warning' then interval '72 hours' else interval '120 hours' end)
 returning id into new_incident_id;
 insert into public.platform_security_incident_events(incident_id,security_event_id,linked_by) values(new_incident_id,target_security_event_id,target_supervisor_user_id);
 insert into public.platform_security_incident_timeline(incident_id,actor_user_id,event_type,new_value,metadata)
 values(new_incident_id,target_supervisor_user_id,'created','open',jsonb_build_object('severity',source_event.severity,'source_event_id',target_security_event_id));
 insert into public.platform_security_incident_timeline(incident_id,actor_user_id,event_type,new_value,metadata)
 values(new_incident_id,target_supervisor_user_id,'security_event_linked',source_event.event_code,jsonb_build_object('security_event_id',target_security_event_id));
 return new_incident_id;
end;
$fn$;
revoke all on function public.create_platform_security_incident(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_platform_security_incident(uuid,uuid,text,text) to service_role;

create or replace function public.update_platform_security_incident(
 target_supervisor_user_id uuid,target_incident_id uuid,target_action text,target_value text default null,target_reason text default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare incident public.platform_security_incidents%rowtype; new_id uuid; clean_reason text:=btrim(coalesce(target_reason,'')); next_status text; target_owner uuid; doc_id uuid;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Trusted supervisor workflow required' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_supervisor_user_id and active=true) then raise exception 'Active platform supervisor required' using errcode='42501'; end if;
 select * into incident from public.platform_security_incidents where id=target_incident_id for update;
 if not found then raise exception 'Security incident not found' using errcode='P0002'; end if;
 if target_action='note' then
  if length(clean_reason)<12 or length(clean_reason)>2000 then raise exception 'Incident note must contain 12 to 2000 characters' using errcode='22023'; end if;
  insert into public.platform_security_incident_timeline(incident_id,actor_user_id,event_type,note) values(incident.id,target_supervisor_user_id,'note_added',clean_reason) returning id into new_id;
 elsif target_action='assign' then
  begin target_owner:=target_value::uuid; exception when others then raise exception 'Invalid supervisor identifier' using errcode='22023'; end;
  if not exists(select 1 from public.platform_verification_supervisors where user_id=target_owner and active=true) then raise exception 'Incident owner must be an active supervisor' using errcode='42501'; end if;
  update public.platform_security_incidents set owner_user_id=target_owner,updated_at=now() where id=incident.id;
  insert into public.platform_security_incident_timeline(incident_id,actor_user_id,event_type,previous_value,new_value)
  values(incident.id,target_supervisor_user_id,'assigned',incident.owner_user_id::text,target_owner::text) returning id into new_id;
 elsif target_action='status' then
  next_status:=coalesce(target_value,'');
  if next_status not in ('open','triaged','investigating','contained','resolved','closed') then raise exception 'Invalid incident status' using errcode='22023'; end if;
  if incident.status='closed' or next_status=incident.status then raise exception 'Incident status transition is not allowed' using errcode='55000'; end if;
  if next_status='closed' and incident.status<>'resolved' then raise exception 'Only a resolved incident can be closed' using errcode='55000'; end if;
  if next_status='resolved' and incident.status not in ('open','triaged','investigating','contained') then raise exception 'Invalid resolution transition' using errcode='55000'; end if;
  if next_status='investigating' and incident.status='resolved' then null;
  elsif next_status='triaged' and incident.status<>'open' then raise exception 'Only an open incident can be triaged' using errcode='55000';
  elsif next_status='contained' and incident.status not in ('triaged','investigating') then raise exception 'Incident must be triaged or investigated before containment' using errcode='55000';
  elsif next_status='investigating' and incident.status not in ('open','triaged','contained') then raise exception 'Invalid investigation transition' using errcode='55000';
  end if;
  if length(clean_reason)<12 or length(clean_reason)>500 then raise exception 'A reason is required for status changes' using errcode='22023'; end if;
  update public.platform_security_incidents set status=next_status,updated_at=now(),resolved_at=case when next_status='resolved' then now() when next_status='investigating' then null else resolved_at end,closed_at=case when next_status='closed' then now() else closed_at end where id=incident.id;
  insert into public.platform_security_incident_timeline(incident_id,actor_user_id,event_type,previous_value,new_value,note)
  values(incident.id,target_supervisor_user_id,'status_changed',incident.status,next_status,clean_reason) returning id into new_id;
 elsif target_action='link_evidence' then
  begin doc_id:=target_value::uuid; exception when others then raise exception 'Invalid evidence document identifier' using errcode='22023'; end;
  if incident.organization_id is null then raise exception 'Incident has no organization scope for evidence association' using errcode='55000'; end if;
  if not exists(select 1 from public.organization_verification_documents where id=doc_id and organization_id=incident.organization_id) then raise exception 'Evidence document is outside the incident organization' using errcode='42501'; end if;
  insert into public.platform_security_incident_evidence(incident_id,document_id,linked_by) values(incident.id,doc_id,target_supervisor_user_id) on conflict(incident_id,document_id) do nothing;
  insert into public.platform_security_incident_timeline(incident_id,actor_user_id,event_type,new_value,metadata)
  values(incident.id,target_supervisor_user_id,'evidence_linked',doc_id::text,jsonb_build_object('document_id',doc_id)) returning id into new_id;
 elsif target_action='recalculate_sla' then
  insert into public.platform_security_incident_timeline(incident_id,actor_user_id,event_type,metadata)
  values(incident.id,target_supervisor_user_id,'sla_recalculated',jsonb_build_object('sla_due_at',incident.sla_due_at,'calculated_at',now(),'sla_state',case when incident.status in ('resolved','closed') then 'stopped' when incident.sla_due_at<now() then 'overdue' when incident.sla_due_at<now()+interval '6 hours' then 'due_soon' else 'on_track' end)) returning id into new_id;
 else raise exception 'Unsupported incident action' using errcode='22023';
 end if;
 return new_id;
end;
$fn$;
revoke all on function public.update_platform_security_incident(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.update_platform_security_incident(uuid,uuid,text,text,text) to service_role;

create or replace function public.get_platform_security_incident_snapshot(
 target_supervisor_user_id uuid,target_status text default null,target_severity text default null,target_page integer default 1,target_page_size integer default 25
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare result jsonb; total_count integer; clean_size integer:=least(50,greatest(10,coalesce(target_page_size,25)));
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Trusted supervisor workflow required' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_supervisor_user_id and active=true) then raise exception 'Active platform supervisor required' using errcode='42501'; end if;
 if target_status is not null and target_status not in ('open','triaged','investigating','contained','resolved','closed') then raise exception 'Invalid incident status filter' using errcode='22023'; end if;
 if target_severity is not null and target_severity not in ('critical','high','warning','info') then raise exception 'Invalid incident severity filter' using errcode='22023'; end if;
 if target_page is null or target_page<1 or target_page>500 then raise exception 'Page must be between 1 and 500' using errcode='22023'; end if;
 select count(*)::integer into total_count from public.platform_security_incidents i where (target_status is null or i.status=target_status) and (target_severity is null or i.severity=target_severity);
 with filtered as (
  select i.*,r.display_name owner_name from public.platform_security_incidents i
  left join public.platform_verification_reviewers r on r.user_id=i.owner_user_id
  where (target_status is null or i.status=target_status) and (target_severity is null or i.severity=target_severity)
  order by case i.severity when 'critical' then 1 when 'high' then 2 when 'warning' then 3 else 4 end,i.sla_due_at asc,i.created_at desc
  offset (target_page-1)*clean_size limit clean_size
 )
 select jsonb_build_object(
  'generated_at',now(),'total',total_count,'page',target_page,'page_size',clean_size,'pages',greatest(1,ceil(total_count::numeric/clean_size)::integer),
  'counts',(select jsonb_build_object('open',count(*) filter(where status='open'),'triaged',count(*) filter(where status='triaged'),'investigating',count(*) filter(where status='investigating'),'contained',count(*) filter(where status='contained'),'resolved',count(*) filter(where status='resolved'),'closed',count(*) filter(where status='closed'),'overdue',count(*) filter(where status not in ('resolved','closed') and sla_due_at<now())) from public.platform_security_incidents),
  'incidents',coalesce((select jsonb_agg(jsonb_build_object('id',id,'incident_number',incident_number,'title',title,'summary',summary,'severity',severity,'status',status,'organization_id',organization_id,'owner_user_id',owner_user_id,'owner_name',owner_name,'sla_due_at',sla_due_at,'sla_state',case when status in ('resolved','closed') then 'stopped' when sla_due_at<now() then 'overdue' when sla_due_at<now()+interval '6 hours' then 'due_soon' else 'on_track' end,'created_at',created_at,'updated_at',updated_at,'security_event_count',(select count(*) from public.platform_security_incident_events l where l.incident_id=f.id),'evidence_count',(select count(*) from public.platform_security_incident_evidence e where e.incident_id=f.id)) order by case severity when 'critical' then 1 when 'high' then 2 when 'warning' then 3 else 4 end,sla_due_at asc,created_at desc) from filtered f),'[]'::jsonb)
 ) into result;
 return result;
end;
$fn$;
revoke all on function public.get_platform_security_incident_snapshot(uuid,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.get_platform_security_incident_snapshot(uuid,text,text,integer,integer) to service_role;

create or replace function public.get_platform_security_incident_detail(target_supervisor_user_id uuid,target_incident_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare result jsonb;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Trusted supervisor workflow required' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_supervisor_user_id and active=true) then raise exception 'Active platform supervisor required' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_security_incidents where id=target_incident_id) then raise exception 'Security incident not found' using errcode='P0002'; end if;
 select jsonb_build_object(
  'incident',(select to_jsonb(i)||jsonb_build_object('owner_name',r.display_name,'sla_state',case when i.status in ('resolved','closed') then 'stopped' when i.sla_due_at<now() then 'overdue' when i.sla_due_at<now()+interval '6 hours' then 'due_soon' else 'on_track' end) from public.platform_security_incidents i left join public.platform_verification_reviewers r on r.user_id=i.owner_user_id where i.id=target_incident_id),
  'timeline',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'actor_user_id',t.actor_user_id,'event_type',t.event_type,'previous_value',t.previous_value,'new_value',t.new_value,'note',t.note,'metadata',t.metadata,'created_at',t.created_at) order by t.created_at desc,t.id desc) from (select * from public.platform_security_incident_timeline where incident_id=target_incident_id order by created_at desc,id desc limit 100) t),'[]'::jsonb),
  'security_events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'event_code',e.event_code,'severity',e.severity,'occurred_at',e.occurred_at,'organization_id',e.organization_id,'document_id',e.document_id) order by e.occurred_at desc) from public.platform_security_incident_events l join public.platform_security_events e on e.id=l.security_event_id where l.incident_id=target_incident_id),'[]'::jsonb),
  'evidence',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'document_id',x.document_id,'created_at',x.created_at) order by x.created_at desc) from (select * from public.platform_security_incident_evidence where incident_id=target_incident_id order by created_at desc limit 25) x),'[]'::jsonb)
 ) into result;
 return result;
end;
$fn$;
revoke all on function public.get_platform_security_incident_detail(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_platform_security_incident_detail(uuid,uuid) to service_role;
