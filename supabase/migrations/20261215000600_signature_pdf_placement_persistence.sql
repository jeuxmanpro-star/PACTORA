-- Persist normalized PDF signature/stamp placements as tenant-scoped records.
-- Placement changes are allowed only before any signer has opened or signed the request.

create table public.signature_placements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  signature_request_id uuid not null,
  signer_id uuid not null,
  asset_id uuid not null,
  placement_kind text not null check (placement_kind in ('signature','stamp')),
  page_number integer not null check (page_number between 1 and 1000),
  x numeric(12,10) not null check (x >= 0 and x < 1),
  y numeric(12,10) not null check (y >= 0 and y < 1),
  width numeric(12,10) not null check (width > 0 and width <= 1),
  height numeric(12,10) not null check (height > 0 and height <= 1),
  rotation_degrees smallint not null default 0 check (rotation_degrees between 0 and 359),
  required boolean not null default true,
  created_at timestamptz not null default now(),
  constraint signature_placements_inside_page check (
    x + width <= 1 and y + height <= 1
  ),
  constraint signature_placements_request_fk
    foreign key (signature_request_id, organization_id)
    references public.signature_requests(id, organization_id) on delete restrict,
  constraint signature_placements_signer_fk
    foreign key (signer_id, signature_request_id, organization_id)
    references public.signature_signers(id, signature_request_id, organization_id) on delete restrict,
  constraint signature_placements_asset_fk
    foreign key (asset_id, organization_id)
    references public.signature_assets(id, organization_id) on delete restrict
);

create index signature_placements_request_page_idx
  on public.signature_placements(signature_request_id, organization_id, page_number, created_at);

alter table public.signature_placements enable row level security;
revoke all on public.signature_placements from anon, authenticated;
grant select on public.signature_placements to authenticated;

create policy signature_placements_select_managers
on public.signature_placements for select to authenticated
using (public.can_manage_org(organization_id));

create or replace function public.replace_signature_placements(
  target_request_id uuid,
  target_placements jsonb
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.signature_requests%rowtype;
  item jsonb;
  signer_value uuid;
  asset_value uuid;
  kind_value text;
  page_value integer;
  x_value numeric;
  y_value numeric;
  width_value numeric;
  height_value numeric;
  rotation_value integer;
  required_value boolean;
  inserted_count integer := 0;
  signer_count integer;
  missing_required_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into request_row
  from public.signature_requests
  where id = target_request_id
  for update;

  if not found or not public.can_manage_org(request_row.organization_id) then
    raise exception 'Signature request is unavailable' using errcode = '42501';
  end if;

  if request_row.status <> 'pending'
     or request_row.expires_at <= now()
     or exists (
       select 1 from public.signature_signers s
       where s.signature_request_id = request_row.id
         and s.organization_id = request_row.organization_id
         and s.status <> 'pending'
     ) then
    raise exception 'Placements are frozen after an invitation is opened or the request changes state'
      using errcode = '55000';
  end if;

  if target_placements is null or jsonb_typeof(target_placements) <> 'array' then
    raise exception 'PDF placements must be supplied as a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(target_placements) < 1 or jsonb_array_length(target_placements) > 100 then
    raise exception 'Between 1 and 100 PDF placements are required' using errcode = '22023';
  end if;

  delete from public.signature_placements
  where signature_request_id = request_row.id
    and organization_id = request_row.organization_id;

  for item in select value from jsonb_array_elements(target_placements)
  loop
    if jsonb_typeof(item) <> 'object'
       or jsonb_typeof(item -> 'signer_id') <> 'string'
       or jsonb_typeof(item -> 'asset_id') <> 'string'
       or jsonb_typeof(item -> 'kind') <> 'string'
       or jsonb_typeof(item -> 'page_number') <> 'number'
       or jsonb_typeof(item -> 'x') <> 'number'
       or jsonb_typeof(item -> 'y') <> 'number'
       or jsonb_typeof(item -> 'width') <> 'number'
       or jsonb_typeof(item -> 'height') <> 'number'
       or jsonb_typeof(item -> 'rotation_degrees') <> 'number'
       or (item ->> 'page_number') !~ '^[0-9]+
      raise exception 'A PDF placement has missing or invalid typed fields' using errcode = '22023';
    end if;

    begin
      signer_value := (item ->> 'signer_id')::uuid;
      asset_value := (item ->> 'asset_id')::uuid;
      page_value := (item ->> 'page_number')::integer;
      x_value := (item ->> 'x')::numeric;
      y_value := (item ->> 'y')::numeric;
      width_value := (item ->> 'width')::numeric;
      height_value := (item ->> 'height')::numeric;
      rotation_value := (item ->> 'rotation_degrees')::integer;
      required_value := (item ->> 'required')::boolean;
    exception when others then
      raise exception 'A PDF placement contains an invalid UUID or numeric value' using errcode = '22023';
    end;

    kind_value := item ->> 'kind';
    if kind_value not in ('signature','stamp')
       or page_value not between 1 and 1000
       or x_value < 0 or y_value < 0
       or width_value <= 0 or height_value <= 0
       or x_value + width_value > 1
       or y_value + height_value > 1
       or rotation_value not between 0 and 359 then
      raise exception 'A PDF placement is outside the permitted page geometry' using errcode = '22023';
    end if;

    if not exists (
      select 1 from public.signature_signers s
      where s.id = signer_value
        and s.signature_request_id = request_row.id
        and s.organization_id = request_row.organization_id
        and s.status = 'pending'
    ) then
      raise exception 'A placement references a signer outside this pending request' using errcode = '23503';
    end if;

    if not exists (
      select 1 from public.signature_assets a
      where a.id = asset_value
        and a.organization_id = request_row.organization_id
        and a.status = 'ready'
        and a.asset_type = kind_value
    ) then
      raise exception 'A placement references an unavailable or mismatched signature asset' using errcode = '23503';
    end if;

    insert into public.signature_placements(
      organization_id, signature_request_id, signer_id, asset_id,
      placement_kind, page_number, x, y, width, height, rotation_degrees, required
    ) values (
      request_row.organization_id, request_row.id, signer_value, asset_value,
      kind_value, page_value, x_value, y_value, width_value, height_value, rotation_value, required_value
    );
    inserted_count := inserted_count + 1;
  end loop;

  select count(*) into signer_count
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id;

  select count(*) into missing_required_count
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and not exists (
      select 1 from public.signature_placements p
      where p.signature_request_id = s.signature_request_id
        and p.organization_id = s.organization_id
        and p.signer_id = s.id
        and p.placement_kind = 'signature'
        and p.required
    );

  if signer_count = 0 or missing_required_count > 0 then
    raise exception 'Every signer must have at least one required signature placement'
      using errcode = '23514';
  end if;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_placements.replaced',
    'signature_request', request_row.id,
    jsonb_build_object('placement_count', inserted_count)
  );

  return inserted_count;
end;
$$;

revoke all on function public.replace_signature_placements(uuid, jsonb) from public;
grant execute on function public.replace_signature_placements(uuid, jsonb) to authenticated;

       or (item ->> 'rotation_degrees') !~ '^[0-9]+
      raise exception 'A PDF placement has missing or invalid typed fields' using errcode = '22023';
    end if;

    begin
      signer_value := (item ->> 'signer_id')::uuid;
      asset_value := (item ->> 'asset_id')::uuid;
      page_value := (item ->> 'page_number')::integer;
      x_value := (item ->> 'x')::numeric;
      y_value := (item ->> 'y')::numeric;
      width_value := (item ->> 'width')::numeric;
      height_value := (item ->> 'height')::numeric;
      rotation_value := (item ->> 'rotation_degrees')::integer;
      required_value := (item ->> 'required')::boolean;
    exception when others then
      raise exception 'A PDF placement contains an invalid UUID or numeric value' using errcode = '22023';
    end;

    kind_value := item ->> 'kind';
    if kind_value not in ('signature','stamp')
       or page_value not between 1 and 1000
       or x_value < 0 or y_value < 0
       or width_value <= 0 or height_value <= 0
       or x_value + width_value > 1
       or y_value + height_value > 1
       or rotation_value not between 0 and 359 then
      raise exception 'A PDF placement is outside the permitted page geometry' using errcode = '22023';
    end if;

    if not exists (
      select 1 from public.signature_signers s
      where s.id = signer_value
        and s.signature_request_id = request_row.id
        and s.organization_id = request_row.organization_id
        and s.status = 'pending'
    ) then
      raise exception 'A placement references a signer outside this pending request' using errcode = '23503';
    end if;

    if not exists (
      select 1 from public.signature_assets a
      where a.id = asset_value
        and a.organization_id = request_row.organization_id
        and a.status = 'ready'
        and a.asset_type = kind_value
    ) then
      raise exception 'A placement references an unavailable or mismatched signature asset' using errcode = '23503';
    end if;

    insert into public.signature_placements(
      organization_id, signature_request_id, signer_id, asset_id,
      placement_kind, page_number, x, y, width, height, rotation_degrees, required
    ) values (
      request_row.organization_id, request_row.id, signer_value, asset_value,
      kind_value, page_value, x_value, y_value, width_value, height_value, rotation_value, required_value
    );
    inserted_count := inserted_count + 1;
  end loop;

  select count(*) into signer_count
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id;

  select count(*) into missing_required_count
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and not exists (
      select 1 from public.signature_placements p
      where p.signature_request_id = s.signature_request_id
        and p.organization_id = s.organization_id
        and p.signer_id = s.id
        and p.placement_kind = 'signature'
        and p.required
    );

  if signer_count = 0 or missing_required_count > 0 then
    raise exception 'Every signer must have at least one required signature placement'
      using errcode = '23514';
  end if;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_placements.replaced',
    'signature_request', request_row.id,
    jsonb_build_object('placement_count', inserted_count)
  );

  return inserted_count;
end;
$$;

revoke all on function public.replace_signature_placements(uuid, jsonb) from public;
grant execute on function public.replace_signature_placements(uuid, jsonb) to authenticated;

       or jsonb_typeof(item -> 'required') <> 'boolean' then
      raise exception 'A PDF placement has missing or invalid typed fields' using errcode = '22023';
    end if;

    begin
      signer_value := (item ->> 'signer_id')::uuid;
      asset_value := (item ->> 'asset_id')::uuid;
      page_value := (item ->> 'page_number')::integer;
      x_value := (item ->> 'x')::numeric;
      y_value := (item ->> 'y')::numeric;
      width_value := (item ->> 'width')::numeric;
      height_value := (item ->> 'height')::numeric;
      rotation_value := (item ->> 'rotation_degrees')::integer;
      required_value := (item ->> 'required')::boolean;
    exception when others then
      raise exception 'A PDF placement contains an invalid UUID or numeric value' using errcode = '22023';
    end;

    kind_value := item ->> 'kind';
    if kind_value not in ('signature','stamp')
       or page_value not between 1 and 1000
       or x_value < 0 or y_value < 0
       or width_value <= 0 or height_value <= 0
       or x_value + width_value > 1
       or y_value + height_value > 1
       or rotation_value not between 0 and 359 then
      raise exception 'A PDF placement is outside the permitted page geometry' using errcode = '22023';
    end if;

    if not exists (
      select 1 from public.signature_signers s
      where s.id = signer_value
        and s.signature_request_id = request_row.id
        and s.organization_id = request_row.organization_id
        and s.status = 'pending'
    ) then
      raise exception 'A placement references a signer outside this pending request' using errcode = '23503';
    end if;

    if not exists (
      select 1 from public.signature_assets a
      where a.id = asset_value
        and a.organization_id = request_row.organization_id
        and a.status = 'ready'
        and a.asset_type = kind_value
    ) then
      raise exception 'A placement references an unavailable or mismatched signature asset' using errcode = '23503';
    end if;

    insert into public.signature_placements(
      organization_id, signature_request_id, signer_id, asset_id,
      placement_kind, page_number, x, y, width, height, rotation_degrees, required
    ) values (
      request_row.organization_id, request_row.id, signer_value, asset_value,
      kind_value, page_value, x_value, y_value, width_value, height_value, rotation_value, required_value
    );
    inserted_count := inserted_count + 1;
  end loop;

  select count(*) into signer_count
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id;

  select count(*) into missing_required_count
  from public.signature_signers s
  where s.signature_request_id = request_row.id
    and s.organization_id = request_row.organization_id
    and not exists (
      select 1 from public.signature_placements p
      where p.signature_request_id = s.signature_request_id
        and p.organization_id = s.organization_id
        and p.signer_id = s.id
        and p.placement_kind = 'signature'
        and p.required
    );

  if signer_count = 0 or missing_required_count > 0 then
    raise exception 'Every signer must have at least one required signature placement'
      using errcode = '23514';
  end if;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    request_row.organization_id, actor_id, 'signature_placements.replaced',
    'signature_request', request_row.id,
    jsonb_build_object('placement_count', inserted_count)
  );

  return inserted_count;
end;
$$;

revoke all on function public.replace_signature_placements(uuid, jsonb) from public;
grant execute on function public.replace_signature_placements(uuid, jsonb) to authenticated;
