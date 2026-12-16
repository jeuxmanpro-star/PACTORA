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
  where value->>'code'='evidence_access_denials' and (s->>'count')::integer>=3) then
  raise exception 'Repeated private evidence denials did not surface as a supervisor signal';
 end if;
 if not exists(select 1 from jsonb_array_elements(snapshot->'signals') as signal(value)
  where value->>'code'='provider_signature_rejections' and (s->>'count')::integer>=3) then
  raise exception 'Repeated provider signature rejects did not surface as a supervisor signal';
 end if;
end;
$test$;
reset role;
update public.platform_verification_supervisors set active=false,revoked_at=now()
where user_id='10000000-0000-4000-8000-000000000001';
delete from public.platform_verification_reviewers where user_id='10000000-0000-4000-8000-000000000001';
