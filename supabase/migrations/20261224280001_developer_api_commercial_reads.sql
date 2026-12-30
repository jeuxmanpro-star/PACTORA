-- PACTORA API v1: scoped read access to commercial documents and contacts.
-- Every read verifies key lifecycle + scope and writes its audit event atomically.

create or replace function public.api_v1_list_sales_documents(
  p_secret_hash text,p_limit integer default 50,p_offset integer default 0
) returns table(
  id uuid,document_number text,document_type text,status text,issue_date date,due_date date,
  currency varchar,subtotal_minor bigint,tax_minor bigint,total_minor bigint,
  contact_id uuid,created_at timestamptz,total_count bigint
)
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_key public.organization_api_keys%rowtype;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$' or p_limit<1 or p_limit>100
    or p_offset<0 or p_offset>100000 then
    raise exception 'Invalid API request' using errcode='22023';
  end if;
  update public.organization_api_keys k set last_used_at=now()
  where k.secret_hash=p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at>now())
    and 'documents:read'=any(k.permissions)
  returning k.* into v_key;
  if not found then raise exception 'Invalid API key or missing documents:read permission' using errcode='42501'; end if;
  insert into public.organization_api_events(organization_id,api_key_id,event_type,resource_type,metadata)
  values(v_key.organization_id,v_key.id,'api.documents.listed','sales_document',jsonb_build_object('limit',p_limit,'offset',p_offset));
  return query select d.id,d.document_number,d.document_type,d.status,d.issue_date,d.due_date,
    d.currency,d.subtotal_minor,d.tax_minor,d.total_minor,d.contact_id,d.created_at,
    (select count(*) from public.sales_documents count_d where count_d.organization_id=v_key.organization_id and count_d.archived_at is null)
  from public.sales_documents d
  where d.organization_id=v_key.organization_id and d.archived_at is null
  order by d.created_at desc,d.id desc limit p_limit offset p_offset;
end;
$function$;

create or replace function public.api_v1_get_sales_document(
  p_secret_hash text,p_document_id uuid
) returns table(
  id uuid,document_number text,document_type text,status text,issue_date date,due_date date,
  currency varchar,subtotal_minor bigint,tax_minor bigint,total_minor bigint,
  contact_id uuid,created_at timestamptz,lines jsonb
)
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_key public.organization_api_keys%rowtype;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$' or p_document_id is null then
    raise exception 'Invalid API request' using errcode='22023';
  end if;
  update public.organization_api_keys k set last_used_at=now()
  where k.secret_hash=p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at>now())
    and 'documents:read'=any(k.permissions)
  returning k.* into v_key;
  if not found then raise exception 'Invalid API key or missing documents:read permission' using errcode='42501'; end if;
  if not exists(select 1 from public.sales_documents d where d.id=p_document_id and d.organization_id=v_key.organization_id and d.archived_at is null) then
    raise exception 'Document not found' using errcode='P0002';
  end if;
  insert into public.organization_api_events(organization_id,api_key_id,event_type,resource_type,resource_id)
  values(v_key.organization_id,v_key.id,'api.document.retrieved','sales_document',p_document_id::text);
  return query select d.id,d.document_number,d.document_type,d.status,d.issue_date,d.due_date,
    d.currency,d.subtotal_minor,d.tax_minor,d.total_minor,d.contact_id,d.created_at,
    coalesce((select jsonb_agg(jsonb_build_object(
      'id',l.id,'position',l.position,'description',l.description,'quantity',l.quantity,
      'unit_price_minor',l.unit_price_minor,'tax_rate',l.tax_rate,
      'line_subtotal_minor',l.line_subtotal_minor,'line_tax_minor',l.line_tax_minor,'line_total_minor',l.line_total_minor
    ) order by l.position) from public.sales_document_lines l where l.sales_document_id=d.id),'[]'::jsonb)
  from public.sales_documents d where d.id=p_document_id and d.organization_id=v_key.organization_id;
end;
$function$;

create or replace function public.api_v1_list_business_contacts(
  p_secret_hash text,p_limit integer default 50,p_offset integer default 0
) returns table(
  id uuid,kind text,display_name text,email text,phone text,tax_identifier text,
  address text,created_at timestamptz,updated_at timestamptz,total_count bigint
)
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_key public.organization_api_keys%rowtype;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$' or p_limit<1 or p_limit>100
    or p_offset<0 or p_offset>100000 then
    raise exception 'Invalid API request' using errcode='22023';
  end if;
  update public.organization_api_keys k set last_used_at=now()
  where k.secret_hash=p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at>now())
    and 'contacts:read'=any(k.permissions)
  returning k.* into v_key;
  if not found then raise exception 'Invalid API key or missing contacts:read permission' using errcode='42501'; end if;
  insert into public.organization_api_events(organization_id,api_key_id,event_type,resource_type,metadata)
  values(v_key.organization_id,v_key.id,'api.contacts.listed','business_contact',jsonb_build_object('limit',p_limit,'offset',p_offset));
  return query select c.id,c.kind,c.display_name,c.email,c.phone,c.tax_identifier,c.address,c.created_at,c.updated_at,
    (select count(*) from public.business_contacts count_c where count_c.organization_id=v_key.organization_id and count_c.archived_at is null)
  from public.business_contacts c where c.organization_id=v_key.organization_id and c.archived_at is null
  order by c.created_at desc,c.id desc limit p_limit offset p_offset;
end;
$function$;

revoke all on function public.api_v1_list_sales_documents(text,integer,integer) from public;
revoke all on function public.api_v1_get_sales_document(text,uuid) from public;
revoke all on function public.api_v1_list_business_contacts(text,integer,integer) from public;
grant execute on function public.api_v1_list_sales_documents(text,integer,integer) to anon,authenticated;
grant execute on function public.api_v1_get_sales_document(text,uuid) to anon,authenticated;
grant execute on function public.api_v1_list_business_contacts(text,integer,integer) to anon,authenticated;
