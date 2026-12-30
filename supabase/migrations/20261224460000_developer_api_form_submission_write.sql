-- Idempotent API v1 form submission. Reuse the canonical published-form validator.
create or replace function public.api_v1_submit_organization_form(
  p_secret_hash text,
  p_form_id uuid,
  p_idempotency_key_hash text,
  p_request_hash text,
  p_answers jsonb
) returns table(state text, response_status integer, response_body jsonb)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_key public.organization_api_keys%rowtype;
  v_form public.organization_forms%rowtype;
  v_idempotency public.organization_api_idempotency%rowtype;
  v_idempotency_id uuid;
  v_inserted boolean := false;
  v_submission_id uuid;
  v_submitted_at timestamptz;
  v_response jsonb;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$'
    or p_form_id is null
    or p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    or p_request_hash !~ '^[a-f0-9]{64}$'
    or p_answers is null
    or pg_catalog.jsonb_typeof(p_answers) <> 'object'
    or pg_catalog.pg_column_size(p_answers) > 65536 then
    raise exception 'Invalid form submission' using errcode = '22023';
  end if;

  update public.organization_api_keys k
  set last_used_at = pg_catalog.now()
  where k.secret_hash = p_secret_hash
    and k.revoked_at is null
    and (k.expires_at is null or k.expires_at > pg_catalog.now())
    and 'forms:write' = any(k.permissions)
  returning k.* into v_key;
  if not found then
    raise exception 'API key missing forms:write permission' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = v_key.organization_id
      and m.user_id = v_key.created_by
      and m.status = 'active'
      and m.role in ('owner','admin','manager')
  ) then
    raise exception 'API key owner no longer has form access' using errcode = '42501';
  end if;

  select f.* into v_form
  from public.organization_forms f
  where f.id = p_form_id
    and f.organization_id = v_key.organization_id
    and f.status = 'published';
  if not found then
    raise exception 'Published form not found' using errcode = 'P0002';
  end if;

  insert into public.organization_api_idempotency(
    api_key_id, organization_id, operation, idempotency_key_hash, request_hash
  ) values (
    v_key.id, v_key.organization_id, 'forms.submissions.create',
    p_idempotency_key_hash, p_request_hash
  )
  on conflict (api_key_id, operation, idempotency_key_hash) do nothing
  returning id into v_idempotency_id;
  v_inserted := found;

  select i.* into v_idempotency
  from public.organization_api_idempotency i
  where i.api_key_id = v_key.id
    and i.operation = 'forms.submissions.create'
    and i.idempotency_key_hash = p_idempotency_key_hash
  for update;

  if v_inserted or v_idempotency.expires_at <= pg_catalog.now()
    or (v_idempotency.state = 'processing' and v_idempotency.lease_until <= pg_catalog.now()) then
    update public.organization_api_idempotency i
    set request_hash = p_request_hash,
        state = 'processing',
        response_status = null,
        response_body = null,
        lease_until = pg_catalog.now() + interval '2 minutes',
        expires_at = pg_catalog.now() + interval '24 hours',
        updated_at = pg_catalog.now()
    where i.id = v_idempotency.id;
  elsif v_idempotency.request_hash <> p_request_hash then
    return query select 'conflict'::text, null::integer, null::jsonb;
    return;
  elsif v_idempotency.state = 'completed' then
    return query select 'replay'::text, v_idempotency.response_status, v_idempotency.response_body;
    return;
  elsif v_idempotency.state = 'processing' then
    return query select 'processing'::text, null::integer, null::jsonb;
    return;
  end if;

  -- The only caller is the server-side API route, which validates the full versioned schema.
  -- Keep this privileged RPC service_role-only so clients cannot bypass that validator.
  insert into public.organization_form_submissions(form_id, answers)
  values (v_form.id, p_answers)
  returning id, submitted_at into v_submission_id, v_submitted_at;

  insert into public.organization_api_events(
    organization_id, actor_user_id, api_key_id, event_type, resource_type, resource_id, metadata
  ) values (
    v_key.organization_id, v_key.created_by, v_key.id,
    'api.form.submission.created', 'form_submission', v_submission_id::text,
    pg_catalog.jsonb_build_object('form_id', p_form_id)
  );

  v_response := pg_catalog.jsonb_build_object(
    'data', pg_catalog.jsonb_build_object(
      'id', v_submission_id,
      'form_id', p_form_id,
      'submitted_at', v_submitted_at
    )
  );

  update public.organization_api_idempotency i
  set state = 'completed',
      response_status = 201,
      response_body = v_response,
      lease_until = pg_catalog.now(),
      expires_at = pg_catalog.now() + interval '24 hours',
      updated_at = pg_catalog.now()
  where i.id = v_idempotency.id;

  return query select 'created'::text, 201, v_response;
end;
$function$;

revoke all on function public.api_v1_submit_organization_form(text,uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.api_v1_submit_organization_form(text,uuid,text,text,jsonb) to service_role;
