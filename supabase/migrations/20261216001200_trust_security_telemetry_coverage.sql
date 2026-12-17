-- Extend the immutable security ledger to private evidence access, provider callbacks and review decisions.
create index if not exists platform_security_events_code_occurred_idx on public.platform_security_events(event_code,occurred_at desc,id desc);

create or replace function public.record_platform_security_event(
 target_event_id uuid,target_event_code text,target_actor_user_id uuid default null,
 target_organization_id uuid default null,target_document_id uuid default null,target_metadata jsonb default '{}'::jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare event_severity text; safe_metadata jsonb:='{}'::jsonb; clean_failure text; clean_status integer;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then
  raise exception 'Trusted application telemetry only' using errcode='42501';
 end if;
 if target_event_id is null or target_event_code is null or target_event_code not in (
  'trust.evidence.access_granted','trust.evidence.access_denied',
  'trust.provider.payload_rejected','trust.provider.signature_rejected',
  'trust.provider.event_conflict','trust.provider.event_replayed',
  'trust.provider.profile_mismatch','trust.provider.persistence_failed'
 ) then raise exception 'Unsupported security event' using errcode='22023'; end if;
 if target_metadata is null or jsonb_typeof(target_metadata)<>'object' then
  raise exception 'Security event metadata must be an object' using errcode='22023';
 end if;
 clean_failure:=target_metadata->>'failure_code';
 if clean_failure is not null and clean_failure !~ '^[a-z0-9_]{1,48}$' then clean_failure:='invalid_value'; end if;
 if target_metadata->>'provider_key'='generic_hmac_v1' then
  safe_metadata:=safe_metadata||jsonb_build_object('provider_key','generic_hmac_v1');
 end if;
 if clean_failure is not null then safe_metadata:=safe_metadata||jsonb_build_object('failure_code',clean_failure); end if;
 if target_metadata->>'resource'='institutional_evidence' then
  safe_metadata:=safe_metadata||jsonb_build_object('resource','institutional_evidence');
 end if;
 event_severity:=case target_event_code
  when 'trust.evidence.access_denied' then 'warning'
  when 'trust.evidence.access_granted' then 'info'
  when 'trust.provider.payload_rejected' then 'warning'
  when 'trust.provider.signature_rejected' then 'high'
  when 'trust.provider.event_conflict' then 'high'
  when 'trust.provider.event_replayed' then 'warning'
  when 'trust.provider.profile_mismatch' then 'warning'
  when 'trust.provider.persistence_failed' then 'high'
  else 'info' end;
 insert into public.platform_security_events(event_code,severity,actor_user_id,organization_id,document_id,
  source_table,source_event_id,metadata,occurred_at)
 values(target_event_code,event_severity,target_actor_user_id,target_organization_id,target_document_id,
  'application_security_events',target_event_id,safe_metadata,now())
 on conflict(source_table,source_event_id) do nothing;
 return target_event_id;
end;
$fn$;
revoke all on function public.record_platform_security_event(uuid,text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.record_platform_security_event(uuid,text,uuid,uuid,uuid,jsonb) to service_role;

create or replace function public.capture_provider_security_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $fn$
begin
 insert into public.platform_security_events(event_code,severity,actor_user_id,organization_id,
  source_table,source_event_id,metadata,occurred_at)
 values('trust.provider.decision_received','info',null,new.organization_id,
  'organization_verification_provider_events',new.id,
  jsonb_build_object('provider_key',new.provider_key,'decision',new.decision,'assurance_level',new.assurance_level),
  new.received_at)
 on conflict(source_table,source_event_id) do nothing;
 return new;
end;
$fn$;
revoke all on function public.capture_provider_security_event() from public,anon,authenticated;
create trigger platform_security_capture_provider_event
 after insert on public.organization_verification_provider_events
 for each row execute function public.capture_provider_security_event();

create or replace function public.capture_review_security_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare event_severity text;
begin
 event_severity:=case new.event_type
  when 'rejected' then 'warning' when 'replacement_requested' then 'warning'
  when 'information_requested' then 'warning' when 'expired' then 'warning' else 'info' end;
 insert into public.platform_security_events(event_code,severity,actor_user_id,organization_id,document_id,
  source_table,source_event_id,metadata,occurred_at)
 values('trust.review.'||new.event_type,event_severity,new.actor_user_id,new.organization_id,new.document_id,
  'organization_verification_document_events',new.id,jsonb_build_object('event_type',new.event_type),new.created_at)
 on conflict(source_table,source_event_id) do nothing;
 return new;
end;
$fn$;
revoke all on function public.capture_review_security_event() from public,anon,authenticated;
create trigger platform_security_capture_review_event
 after insert on public.organization_verification_document_events
 for each row execute function public.capture_review_security_event();

-- Extend the existing supervisor snapshot with operational signals from the new telemetry sources.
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
   union all select 'evidence_access_denials','warning',count(*)::integer,'Au moins trois refus d’accès aux pièces privées sur 24 heures' from public.platform_security_events where event_code='trust.evidence.access_denied' and occurred_at>=now()-interval '24 hours' having count(*)>=3
   union all select 'provider_signature_rejections','high',count(*)::integer,'Au moins trois callbacks fournisseur rejetés sur 24 heures' from public.platform_security_events where event_code='trust.provider.signature_rejected' and occurred_at>=now()-interval '24 hours' having count(*)>=3
   union all select 'provider_event_conflicts','high',count(*)::integer,'Au moins trois conflits d’identifiants d’événement fournisseur sur 24 heures' from public.platform_security_events where event_code='trust.provider.event_conflict' and occurred_at>=now()-interval '24 hours' having count(*)>=3
   union all select 'provider_replay_burst','warning',count(*)::integer,'Au moins trois rejeux idempotents de callbacks sur 24 heures' from public.platform_security_events where event_code='trust.provider.event_replayed' and occurred_at>=now()-interval '24 hours' having count(*)>=3
  ) q
 )
 select jsonb_build_object('generated_at',now(),'total',total_count,'page',clean_page,'page_size',clean_size,'pages',greatest(1,ceil(total_count::numeric/clean_size)::integer),'counts',severity_counts.counts,'signals',signals.items,'events',page_json.events) into result from page_json,severity_counts,signals;
 return result;
end;
$fn$;
revoke all on function public.get_platform_security_center_snapshot(uuid,timestamptz,timestamptz,text,integer,integer) from public,anon,authenticated;
grant execute on function public.get_platform_security_center_snapshot(uuid,timestamptz,timestamptz,text,integer,integer) to service_role;
