\set ON_ERROR_STOP on

-- Every API credential/resource SECURITY DEFINER function must pin an empty search_path.
do $test$
declare
  target regprocedure;
  targets regprocedure[] := array[
    'public.authenticate_organization_api_key(text)'::regprocedure,
    'public.api_v1_list_organization_forms(text,integer,integer)'::regprocedure,
    'public.api_v1_get_organization_form(text,uuid)'::regprocedure,
    'public.api_v1_list_form_submissions(text,uuid,integer,integer)'::regprocedure,
    'public.api_v1_list_events(text,integer,integer)'::regprocedure,
    'public.api_v1_list_sales_documents(text,integer,integer)'::regprocedure,
    'public.api_v1_get_sales_document(text,uuid)'::regprocedure,
    'public.api_v1_list_business_contacts(text,integer,integer)'::regprocedure,
    'public.api_v1_begin_idempotent_request(text,text,text,text,text)'::regprocedure,
    'public.api_v1_complete_idempotent_request(text,text,text,text,integer,jsonb)'::regprocedure,
    'public.api_v1_create_business_contact(text,text,text,text,text,text,text)'::regprocedure,
    'public.api_v1_create_business_contact_idempotent(text,text,text,text,text,text,text,text,text)'::regprocedure,
    'public.consume_organization_api_rate_limit(text,integer,integer)'::regprocedure,
    'public.purge_expired_api_idempotency()'::regprocedure
  ];
  config text[];
begin
  foreach target in array targets loop
    select p.proconfig into config
    from pg_catalog.pg_proc p
    where p.oid = target;

    if config is null or not exists (
      select 1 from pg_catalog.unnest(config) setting
      where setting in ('search_path=', 'search_path=""')
    ) then
      raise exception 'Developer API function % does not pin an empty search_path', target;
    end if;
  end loop;
end;
$test$;

-- The raw PUBLIC role must not receive direct EXECUTE on the privileged functions.
do $test$
declare
  target regprocedure;
  targets regprocedure[] := array[
    'public.authenticate_organization_api_key(text)'::regprocedure,
    'public.api_v1_list_organization_forms(text,integer,integer)'::regprocedure,
    'public.api_v1_get_organization_form(text,uuid)'::regprocedure,
    'public.api_v1_list_form_submissions(text,uuid,integer,integer)'::regprocedure,
    'public.api_v1_list_events(text,integer,integer)'::regprocedure,
    'public.api_v1_list_sales_documents(text,integer,integer)'::regprocedure,
    'public.api_v1_get_sales_document(text,uuid)'::regprocedure,
    'public.api_v1_list_business_contacts(text,integer,integer)'::regprocedure,
    'public.api_v1_begin_idempotent_request(text,text,text,text,text)'::regprocedure,
    'public.api_v1_complete_idempotent_request(text,text,text,text,integer,jsonb)'::regprocedure,
    'public.api_v1_create_business_contact(text,text,text,text,text,text,text)'::regprocedure,
    'public.api_v1_create_business_contact_idempotent(text,text,text,text,text,text,text,text,text)'::regprocedure,
    'public.consume_organization_api_rate_limit(text,integer,integer)'::regprocedure,
    'public.purge_expired_api_idempotency()'::regprocedure
  ];
begin
  foreach target in array targets loop
    if exists (
      select 1
      from pg_catalog.pg_proc p,
           lateral pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) acl
      where p.oid = target
        and acl.grantee = 0
        and acl.privilege_type = 'EXECUTE'
    ) then
      raise exception 'PUBLIC can execute privileged developer API function %', target;
    end if;
  end loop;
end;
$test$;

-- The fixed-window quota is server policy; clients cannot choose a larger quota or shorter window.
do $test$
declare
  target regprocedure := 'public.consume_organization_api_rate_limit(text,integer,integer)'::regprocedure;
begin
  if has_function_privilege('anon', target, 'EXECUTE')
    or has_function_privilege('authenticated', target, 'EXECUTE') then
    raise exception 'API client roles can override developer API rate-limit policy';
  end if;
  if not has_function_privilege('service_role', target, 'EXECUTE') then
    raise exception 'service_role cannot enforce developer API rate limits';
  end if;
end;
$test$;

-- Internal idempotency and quota state is never directly readable or writable by API roles.
do $test$
begin
  if has_table_privilege('anon','public.organization_api_idempotency','SELECT')
    or has_table_privilege('authenticated','public.organization_api_idempotency','SELECT')
    or has_table_privilege('anon','public.organization_api_idempotency','INSERT')
    or has_table_privilege('authenticated','public.organization_api_idempotency','UPDATE')
    or has_table_privilege('anon','public.organization_api_rate_limits','SELECT')
    or has_table_privilege('authenticated','public.organization_api_rate_limits','INSERT') then
    raise exception 'API roles have direct access to internal idempotency or quota tables';
  end if;
end;
$test$;


-- Administrative RPCs are callable only by signed-in users, never anonymous clients.
do $test$
declare
  target regprocedure;
  targets regprocedure[] := array[
    'public.create_organization_api_key(uuid,text,text,text,text[],timestamptz)'::regprocedure,
    'public.list_organization_api_keys(uuid)'::regprocedure,
    'public.revoke_organization_api_key(uuid,uuid)'::regprocedure,
    'public.create_purchase_order_supplier_portal_link(uuid,uuid,integer)'::regprocedure,
    'public.revoke_purchase_order_supplier_portal_links(uuid,uuid)'::regprocedure,
    'public.create_signature_envelope(uuid,uuid,uuid,text,text,timestamptz,text,jsonb)'::regprocedure,
    'public.revoke_signature_envelope(uuid,uuid)'::regprocedure,
    'public.send_signature_envelope(uuid,uuid)'::regprocedure
  ];
begin
  foreach target in array targets loop
    if has_function_privilege('anon', target, 'EXECUTE') then
      raise exception 'Anonymous clients can execute administrative RPC %', target;
    end if;
    if not has_function_privilege('authenticated', target, 'EXECUTE') then
      raise exception 'Authenticated clients cannot execute required administrative RPC %', target;
    end if;
  end loop;
end;
$test$;

-- Trigger-returning functions are implementation details and must not be exposed as RPCs.
do $test$
declare
  exposed_function text;
begin
  select p.oid::regprocedure::text into exposed_function
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.prorettype = 'trigger'::regtype
    and (
      has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
    )
  limit 1;
  if exposed_function is not null then
    raise exception 'Trigger implementation function remains callable through API roles: %', exposed_function;
  end if;
end;
$test$;

-- Completing a generic idempotency response is an internal server callback.
do $test$
declare
  target regprocedure := 'public.api_v1_complete_idempotent_request(text,text,text,text,integer,jsonb)'::regprocedure;
begin
  if has_function_privilege('anon', target, 'EXECUTE')
    or has_function_privilege('authenticated', target, 'EXECUTE') then
    raise exception 'Client roles can forge generic API idempotency responses';
  end if;
  if not has_function_privilege('service_role', target, 'EXECUTE') then
    raise exception 'service_role cannot complete generic API idempotency responses';
  end if;
end;
$test$;
