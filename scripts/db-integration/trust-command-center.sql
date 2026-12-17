-- Integration coverage for the supervisor-only Trust Command Center snapshot.
\set ON_ERROR_STOP on

insert into auth.users(id,email) values
 ('f1000000-0000-4000-8000-000000000001','trust-supervisor-test@example.test')
on conflict (id) do nothing;
insert into public.platform_verification_reviewers(user_id,display_name,active)
values ('f1000000-0000-4000-8000-000000000001','Trust Test Supervisor',true)
on conflict (user_id) do update set active=true;
insert into public.platform_verification_supervisors(user_id,active)
values ('f1000000-0000-4000-8000-000000000001',true)
on conflict (user_id) do update set active=true,revoked_at=null;

-- The function must not be executable by browser roles, even with a forged JWT role claim.
set role authenticated;
select set_config('request.jwt.claim.role','service_role',false);
do $test$
begin
  begin
    perform public.get_trust_command_center_snapshot('f1000000-0000-4000-8000-000000000001');
    raise exception 'Authenticated role unexpectedly executed the supervisor snapshot RPC';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;

-- Service-role execution still requires an active supervisor grant.
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $test$
begin
  begin
    perform public.get_trust_command_center_snapshot('f1000000-0000-4000-8000-000000000099');
    raise exception 'Snapshot RPC accepted an ungranted supervisor identity';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A valid supervisor receives a bounded aggregate-only snapshot with stable top-level shape.
do $test$
declare snapshot jsonb;
begin
  snapshot:=public.get_trust_command_center_snapshot('f1000000-0000-4000-8000-000000000001');
  if jsonb_typeof(snapshot)<>'object'
    or not (snapshot ?& array['generated_at','totals','document_statuses','trust_statuses','reviewers','reassignments'])
    or jsonb_typeof(snapshot->'totals')<>'object'
    or jsonb_typeof(snapshot->'document_statuses')<>'array'
    or jsonb_typeof(snapshot->'trust_statuses')<>'array'
    or jsonb_typeof(snapshot->'reviewers')<>'array'
    or jsonb_typeof(snapshot->'reassignments')<>'array'
    or jsonb_array_length(snapshot->'reassignments')>25 then
    raise exception 'Supervisor snapshot has an invalid shape or exceeds its reassignment bound';
  end if;
  if snapshot ?| array['storage_path','signed_url','legal_identifier','provider_payload'] then
    raise exception 'Supervisor snapshot exposed a prohibited sensitive field';
  end if;
  if (snapshot->'totals'->>'reviewers_supervisors')::integer
     <> (select count(*)::integer from public.platform_verification_supervisors where active=true) then
    raise exception 'Supervisor aggregate does not match active supervisor records';
  end if;
end;
$test$;
reset role;

-- Revocation takes effect immediately, without deleting the reviewer identity.
update public.platform_verification_supervisors
set active=false,revoked_at=now()
where user_id='f1000000-0000-4000-8000-000000000001';
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $test$
begin
  begin
    perform public.get_trust_command_center_snapshot('f1000000-0000-4000-8000-000000000001');
    raise exception 'Revoked supervisor unexpectedly retained snapshot access';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;

delete from public.platform_verification_supervisors where user_id='f1000000-0000-4000-8000-000000000001';
delete from public.platform_verification_reviewers where user_id='f1000000-0000-4000-8000-000000000001';
delete from auth.users where id='f1000000-0000-4000-8000-000000000001';

-- Browser roles cannot invoke application telemetry, even with a forged role claim.
set role authenticated;
select set_config('request.jwt.claim.role','service_role',false);
do $test$
begin
 begin
  perform public.record_platform_security_event('f2000000-0000-4000-8000-000000000099','trust.provider.signature_rejected',null,null,null,'{}'::jsonb);
  raise exception 'Authenticated role unexpectedly wrote platform security telemetry';
 exception when insufficient_privilege then null;
 end;
end;
$test$;
reset role;

-- Application telemetry is service-role only, idempotent and allowlist-sanitized.
-- Temporarily grant UPDATE in this disposable test DB so the immutability trigger, not ACL, rejects the mutation.
grant update on public.platform_security_events to service_role;
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $test$
declare event_id uuid:='f2000000-0000-4000-8000-000000000001'; stored public.platform_security_events%rowtype;
begin
 perform public.record_platform_security_event(event_id,'trust.provider.signature_rejected',null,null,null,
  '{"failure_code":"signature_or_schema_invalid","provider_key":"generic_hmac_v1","raw_payload":"must_not_be_stored","secret":"must_not_be_stored"}'::jsonb);
 perform public.record_platform_security_event(event_id,'trust.provider.signature_rejected',null,null,null,
  '{"failure_code":"signature_or_schema_invalid"}'::jsonb);
 select * into stored from public.platform_security_events
  where source_table='application_security_events' and source_event_id=event_id;
 if not found or stored.severity<>'high'
  or stored.metadata->>'failure_code'<>'signature_or_schema_invalid'
  or stored.metadata ? 'raw_payload' or stored.metadata ? 'secret' then
  raise exception 'Security telemetry did not preserve severity, idempotency and metadata minimization';
 end if;
 if (select count(*) from public.platform_security_events where source_table='application_security_events' and source_event_id=event_id)<>1 then
  raise exception 'Security telemetry duplicate event was not idempotent';
 end if;
 begin
  update public.platform_security_events set severity='info' where id=stored.id;
  raise exception 'Security ledger allowed event mutation';
 exception when object_not_in_prerequisite_state then null;
 end;
end;
$test$;
reset role;
revoke update on public.platform_security_events from service_role;

-- Database triggers mirror trusted provider decisions and institutional review decisions.
do $test$
declare provider_row_id uuid; document_id uuid:='f3000000-0000-4000-8000-000000000001'; review_event_id uuid;
 org_id uuid:=(select id from public.organizations where slug='pactora-test-org');
begin
 insert into public.organization_verification_provider_events(
  organization_id,provider_key,provider_event_id,provider_subject,profile_submitted_at,
  decision,assurance_level,reason_code,checked_at,evidence_sha256,payload_sha256
 ) values(org_id,'generic_hmac_v1','trust-ci-provider-event-001','test-subject',
  now(),'verified','high','ci_test',now(),repeat('a',64),repeat('b',64))
 returning id into provider_row_id;
 if not exists(select 1 from public.platform_security_events
  where source_table='organization_verification_provider_events' and source_event_id=provider_row_id
   and event_code='trust.provider.decision_received'
   and metadata->>'decision'='verified'
   and not (metadata ? 'provider_subject')) then
  raise exception 'Provider decision trigger did not create minimized security telemetry';
 end if;

 insert into public.organization_verification_documents(id,organization_id,category,title,created_by)
 values(document_id,org_id,'other','Trust telemetry test evidence','10000000-0000-4000-8000-000000000001');
 insert into public.organization_verification_document_events(
  organization_id,document_id,event_type,actor_user_id,metadata
 ) values(org_id,document_id,'accepted','10000000-0000-4000-8000-000000000001','{"reason_code":"ci_test"}'::jsonb)
 returning id into review_event_id;
 if not exists(select 1 from public.platform_security_events
  where source_table='organization_verification_document_events' and source_event_id=review_event_id
   and event_code='trust.review.accepted' and severity='info') then
  raise exception 'Evidence review trigger did not create the security ledger event';
 end if;
end;
$test$;

-- Repeated access denials and provider signature rejects surface as explainable supervisor signals.
insert into public.platform_verification_reviewers(user_id,display_name,active)
values('10000000-0000-4000-8000-000000000001','Trust Telemetry Supervisor',true)
on conflict(user_id) do update set active=true;
insert into public.platform_verification_supervisors(user_id,active)
values('10000000-0000-4000-8000-000000000001',true)
on conflict(user_id) do update set active=true,revoked_at=null;
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $test$
declare snapshot jsonb;
begin
 perform public.record_platform_security_event('f2000000-0000-4000-8000-000000000002','trust.evidence.access_denied',null,null,null,'{"failure_code":"assignment_required"}'::jsonb);
 perform public.record_platform_security_event('f2000000-0000-4000-8000-000000000003','trust.evidence.access_denied',null,null,null,'{"failure_code":"assignment_required"}'::jsonb);
 perform public.record_platform_security_event('f2000000-0000-4000-8000-000000000004','trust.evidence.access_denied',null,null,null,'{"failure_code":"assignment_required"}'::jsonb);
 perform public.record_platform_security_event('f2000000-0000-4000-8000-000000000005','trust.provider.signature_rejected',null,null,null,'{"failure_code":"signature_or_schema_invalid"}'::jsonb);
 perform public.record_platform_security_event('f2000000-0000-4000-8000-000000000006','trust.provider.signature_rejected',null,null,null,'{"failure_code":"signature_or_schema_invalid"}'::jsonb);
 perform public.record_platform_security_event('f2000000-0000-4000-8000-000000000007','trust.provider.signature_rejected',null,null,null,'{"failure_code":"signature_or_schema_invalid"}'::jsonb);
 snapshot:=public.get_platform_security_center_snapshot('10000000-0000-4000-8000-000000000001',now()-interval '30 days',now(),null,1,25);
 if not exists(select 1 from jsonb_array_elements(snapshot->'signals') as signal(value)
  where value->>'code'='evidence_access_denials' and (value->>'count')::integer>=3) then
  raise exception 'Repeated private evidence denials did not surface as a supervisor signal';
 end if;
 if not exists(select 1 from jsonb_array_elements(snapshot->'signals') as signal(value)
  where value->>'code'='provider_signature_rejections' and (value->>'count')::integer>=3) then
  raise exception 'Repeated provider signature rejects did not surface as a supervisor signal';
 end if;
end;
$test$;
reset role;
delete from public.platform_verification_supervisors where user_id='10000000-0000-4000-8000-000000000001';
delete from public.platform_verification_reviewers where user_id='10000000-0000-4000-8000-000000000001';


-- Security incident management: lifecycle, role gates, idempotency, immutable timeline and bounded detail.
insert into auth.users(id,email) values
 ('f4000000-0000-4000-8000-000000000001','incident-supervisor@example.test'),
 ('f4000000-0000-4000-8000-000000000002','incident-supervisor-two@example.test')
on conflict(id) do nothing;
insert into public.platform_verification_reviewers(user_id,display_name,active) values
 ('f4000000-0000-4000-8000-000000000001','Incident Supervisor One',true),
 ('f4000000-0000-4000-8000-000000000002','Incident Supervisor Two',true)
on conflict(user_id) do update set active=true;
insert into public.platform_verification_supervisors(user_id,active) values
 ('f4000000-0000-4000-8000-000000000001',true),
 ('f4000000-0000-4000-8000-000000000002',true)
on conflict(user_id) do update set active=true,revoked_at=null;

grant update on public.platform_security_incident_timeline to service_role;
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $incident$
declare
 org_id uuid:=(select id from public.organizations where slug='pactora-test-org');
 event_id uuid:='f4100000-0000-4000-8000-000000000001';
 case_id uuid;
 repeated_id uuid;
 timeline_count integer;
 snapshot jsonb;
 detail jsonb;
begin
 insert into public.platform_security_events(event_code,severity,organization_id,source_table,source_event_id,metadata,occurred_at)
 values('trust.test.security_incident','high',org_id,'incident_ci_test',event_id,
  '{"failure_code":"controlled_test","secret":"must_not_be_copied"}'::jsonb,now());

 case_id:=public.create_platform_security_incident(
  'f4000000-0000-4000-8000-000000000001',event_id,
  'Test incident lifecycle','Controlled integration test for the supervisor incident workflow.'
 );
 repeated_id:=public.create_platform_security_incident(
  'f4000000-0000-4000-8000-000000000001',event_id,
  'Duplicate incident retry','This retry must return the original incident identifier.'
 );
 if case_id<>repeated_id then raise exception 'Incident creation retry was not idempotent'; end if;
 if (select count(*) from public.platform_security_incident_events where security_event_id=event_id)<>1 then
  raise exception 'A security event was linked to more than one incident';
 end if;

 perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'status','triaged','Supervisor reviewed the event and opened triage.');
 perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'assign','f4000000-0000-4000-8000-000000000002',null);
 perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'note',null,'Initial investigation confirms a controlled test scenario.');
 perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'link_evidence','f3000000-0000-4000-8000-000000000001',null);
 perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'status','investigating','Investigation started after triage review.');
 perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'status','contained','Containment completed and documented for the test.');
 perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'status','resolved','The controlled test incident has been resolved.');
 perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'status','investigating','Reopening to verify the documented state transition.');
 perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'recalculate_sla',null,null);

 begin
  perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'status','closed','Cannot close an unresolved case.');
  raise exception 'Incident closed before resolution';
 exception when object_not_in_prerequisite_state then null;
 end;
 begin
  perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'assign','f4000000-0000-4000-8000-000000000099',null);
  raise exception 'Incident accepted an inactive/unregistered owner';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.update_platform_security_incident('f4000000-0000-4000-8000-000000000001',case_id,'link_evidence','f3000000-0000-4000-8000-000000000099',null);
  raise exception 'Incident accepted an unknown evidence document';
 exception when insufficient_privilege then null;
 end;

 select count(*) into timeline_count from public.platform_security_incident_timeline where platform_security_incident_timeline.incident_id=case_id;
 if timeline_count<9 then raise exception 'Incident timeline is missing lifecycle events'; end if;
 begin
  update public.platform_security_incident_timeline set note='tampered' where platform_security_incident_timeline.incident_id=case_id;
  raise exception 'Incident timeline allowed mutation';
 exception when object_not_in_prerequisite_state then null;
 end;

 snapshot:=public.get_platform_security_incident_snapshot('f4000000-0000-4000-8000-000000000001',null,null,1,25);
 if jsonb_typeof(snapshot)<>'object' or not(snapshot ?& array['generated_at','total','counts','incidents'])
  or jsonb_array_length(snapshot->'incidents')>25 then
  raise exception 'Incident snapshot shape or pagination bound is invalid';
 end if;
 detail:=public.get_platform_security_incident_detail('f4000000-0000-4000-8000-000000000001',case_id);
 if jsonb_array_length(detail->'timeline')>100 or jsonb_array_length(detail->'evidence')>25
  or jsonb_array_length(detail->'security_events')<>1 then
  raise exception 'Incident detail returned invalid or unbounded related data';
 end if;
 if (detail->'security_events'->0) ? 'metadata' or (detail->'security_events'->0) ? 'secret'
  or (detail->'incident') ? 'storage_path' then
  raise exception 'Incident detail exposed source metadata or storage references';
 end if;
end;
$incident$;
reset role;
revoke update on public.platform_security_incident_timeline from service_role;

-- A forged service-role claim does not grant authenticated browser roles access.
set role authenticated;
select set_config('request.jwt.claim.role','service_role',false);
do $incident$
begin
 begin
  perform public.get_platform_security_incident_snapshot('f4000000-0000-4000-8000-000000000001',null,null,1,25);
  raise exception 'Authenticated role unexpectedly read incident records';
 exception when insufficient_privilege then null;
 end;
end;
$incident$;
reset role;

delete from public.platform_verification_supervisors where user_id in ('f4000000-0000-4000-8000-000000000001','f4000000-0000-4000-8000-000000000002');
delete from public.platform_verification_reviewers where user_id in ('f4000000-0000-4000-8000-000000000001','f4000000-0000-4000-8000-000000000002');
delete from auth.users where id in ('f4000000-0000-4000-8000-000000000001','f4000000-0000-4000-8000-000000000002');
