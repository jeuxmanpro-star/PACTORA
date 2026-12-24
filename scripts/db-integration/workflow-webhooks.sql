\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare
  v_org uuid; v_owner uuid; v_workflow uuid := gen_random_uuid();
  v_endpoint uuid; v_delivery uuid; v_count integer;
begin
  select o.id,m.user_id into v_org,v_owner
  from public.organizations o join public.organization_memberships m on m.organization_id=o.id
  where m.status='active' and m.role='owner' order by o.created_at limit 1;
  if v_org is null then raise exception 'Webhook integration test requires an owner organization'; end if;

  insert into public.organization_workflows(id,organization_id,name,workflow_data,created_by,updated_by,is_enabled)
  values(v_workflow,v_org,'Webhook integration fixture',
    '{"name":"Webhook integration fixture","layoutDirection":"DOWN","nodes":[{"id":"incoming","type":"pactora-webhook-trigger","data":{"label":"Webhook entrant","method":"POST"}}],"edges":[],"globalVariables":{}}',
    v_owner,v_owner,true);

  insert into public.organization_workflow_webhook_endpoints(
    organization_id,workflow_id,trigger_node_id,secret_ciphertext,secret_iv,secret_tag,created_by
  ) values(v_org,v_workflow,'incoming','dGVzdA==',repeat('a',24),repeat('b',32),v_owner)
  returning id into v_endpoint;

  insert into public.organization_workflow_webhook_deliveries(endpoint_id,idempotency_key,payload_hash,payload)
  values(v_endpoint,'integration-test-0001',repeat('b',64),'{"event":"sample"}')
  returning id into v_delivery;
  insert into public.organization_workflow_webhook_deliveries(endpoint_id,idempotency_key,payload_hash,payload)
  values(v_endpoint,'integration-test-0001',repeat('b',64),'{"event":"sample"}')
  on conflict(endpoint_id,idempotency_key) do nothing;
  select count(*) into v_count from public.organization_workflow_webhook_deliveries
    where endpoint_id=v_endpoint and idempotency_key='integration-test-0001';
  if v_count <> 1 then raise exception 'Webhook delivery idempotency constraint failed: %',v_count; end if;
  if not exists(select 1 from public.organization_workflow_webhook_endpoints where id=v_endpoint and secret_ciphertext='dGVzdA==' and secret_iv=repeat('a',24) and secret_tag=repeat('b',32)) then
    raise exception 'Encrypted webhook endpoint secret was not persisted';
  end if;
end $$;
rollback;
