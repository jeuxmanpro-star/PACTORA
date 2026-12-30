\set ON_ERROR_STOP on
select id as org_a from public.organizations where slug = 'pactora-test-org' \gset
select id as org_b from public.organizations where slug = 'second-test-org' \gset
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.org_b', :'org_b', false);
insert into auth.users (id, email, raw_user_meta_data)
select ('40000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'ai-rate-' || g::text || '@example.test', jsonb_build_object('full_name', 'AI Rate Test ' || g::text)
from generate_series(1, 10) g;
insert into public.organization_memberships (organization_id, user_id, role, status)
select :'org_b', u.id, 'member', 'active' from auth.users u where u.email like 'ai-rate-%@example.test';

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', false);
select public.set_organization_ai_consent(:'org_a', true, '2026-12-29-v1');
select 1 / case when (select provider_enabled from public.get_organization_ai_settings(:'org_a', '2026-12-29-v1')) then 1 else 0 end;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","role":"authenticated"}', false);
do $viewer_cannot_change$ begin
  begin
    perform public.set_organization_ai_consent(current_setting('pactora.test.org_a')::uuid, false, '2026-12-29-v1');
    raise exception 'Viewer unexpectedly changed PACTOR-AI consent';
  exception when insufficient_privilege then null; end;
end; $viewer_cannot_change$;
select 1 / case when (select provider_enabled from public.get_organization_ai_settings(:'org_a', '2026-12-29-v1')) then 1 else 0 end;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","role":"authenticated"}', false);
do $outsider_cannot_read$ begin
  begin
    perform * from public.get_organization_ai_settings(current_setting('pactora.test.org_a')::uuid, '2026-12-29-v1');
    raise exception 'Outsider unexpectedly read PACTOR-AI settings';
  exception when insufficient_privilege then null; end;
end; $outsider_cannot_read$;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', false);
select public.set_organization_ai_consent(:'org_a', false, '2026-12-29-v1');
select 1 / case when not (select provider_enabled from public.get_organization_ai_settings(:'org_a', '2026-12-29-v1')) then 1 else 0 end;
select public.set_organization_ai_consent(:'org_a', true, '2026-12-29-v1');
select 1 / case when
  jsonb_typeof(public.get_pactor_ai_workspace_snapshot(:'org_a', 'XOF', current_date - 365, current_date)->'sales'->'sampledTotalMinor') = 'string'
  and jsonb_typeof(public.get_pactor_ai_workspace_snapshot(:'org_a', 'XOF', current_date - 365, current_date)->'expenses'->'sampledTotalMinor') = 'string'
  and jsonb_typeof(public.get_pactor_ai_workspace_snapshot(:'org_a', 'XOF', current_date - 365, current_date)->'sales'->'periodRecordCount') = 'number'
  then 1 else 0 end;
do $outsider_cannot_snapshot$ begin
  begin
    perform public.get_pactor_ai_workspace_snapshot(current_setting('pactora.test.org_b')::uuid, 'XOF', current_date - 365, current_date);
    raise exception 'Outsider unexpectedly read another organization snapshot';
  exception when insufficient_privilege then null; end;
end; $outsider_cannot_snapshot$;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","role":"authenticated"}', false);
select public.set_organization_ai_consent(:'org_b', true, '2026-12-29-v1');
reset role;

set role service_role;
do $quota_test$
declare v_result record; v_user uuid; i integer; j integer;
begin
  for i in 1..10 loop
    select * into v_result from public.consume_organization_ai_request_quota(current_setting('pactora.test.org_a')::uuid, '10000000-0000-4000-8000-000000000001');
    if not v_result.allowed then raise exception 'User quota blocked request % before allowance', i; end if;
  end loop;
  select * into v_result from public.consume_organization_ai_request_quota(current_setting('pactora.test.org_a')::uuid, '10000000-0000-4000-8000-000000000001');
  if v_result.allowed or v_result.retry_after_seconds < 1 then raise exception '11th user request was not rate limited'; end if;
  begin
    perform public.consume_organization_ai_request_quota(current_setting('pactora.test.org_b')::uuid, '10000000-0000-4000-8000-000000000001');
    raise exception 'Cross-organization quota mutation unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  for i in 1..10 loop
    v_user := ('40000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid;
    for j in 1..10 loop
      select * into v_result from public.consume_organization_ai_request_quota(current_setting('pactora.test.org_b')::uuid, v_user);
      if not v_result.allowed then raise exception 'Organization quota blocked member % request % before 100 requests', i, j; end if;
    end loop;
  end loop;
  select * into v_result from public.consume_organization_ai_request_quota(current_setting('pactora.test.org_b')::uuid, '20000000-0000-4000-8000-000000000002');
  if v_result.allowed or v_result.retry_after_seconds < 1 then raise exception '101st organization request was not rate limited'; end if;
end; $quota_test$;
reset role;

select 1 / case when count(*) = 4 then 1 else 0 end from public.organization_ai_consent_events where organization_id in (:'org_a', :'org_b');
select 1 / case when
  has_function_privilege('authenticated', 'public.get_organization_ai_settings(uuid,text)'::regprocedure, 'EXECUTE')
  and has_function_privilege('authenticated', 'public.set_organization_ai_consent(uuid,boolean,text)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('anon', 'public.get_organization_ai_settings(uuid,text)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('anon', 'public.set_organization_ai_consent(uuid,boolean,text)'::regprocedure, 'EXECUTE')
  and has_function_privilege('service_role', 'public.consume_organization_ai_request_quota(uuid,uuid)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.consume_organization_ai_request_quota(uuid,uuid)'::regprocedure, 'EXECUTE')
  and has_function_privilege('authenticated', 'public.get_pactor_ai_workspace_snapshot(uuid,text,date,date)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('anon', 'public.get_pactor_ai_workspace_snapshot(uuid,text,date,date)'::regprocedure, 'EXECUTE')
  and not (select p.prosecdef from pg_catalog.pg_proc p where p.oid = 'public.get_pactor_ai_workspace_snapshot(uuid,text,date,date)'::regprocedure)
  then 1 else 0 end;
select 1 / case when
  not has_table_privilege('authenticated', 'public.organization_ai_settings', 'SELECT')
  and not has_table_privilege('authenticated', 'public.organization_ai_consent_events', 'SELECT')
  and not has_table_privilege('authenticated', 'public.organization_ai_user_rate_limits', 'SELECT')
  and not has_table_privilege('authenticated', 'public.organization_ai_org_rate_limits', 'SELECT')
  then 1 else 0 end;
