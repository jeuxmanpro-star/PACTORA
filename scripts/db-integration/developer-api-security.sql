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
