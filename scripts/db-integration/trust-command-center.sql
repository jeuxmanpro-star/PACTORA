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
