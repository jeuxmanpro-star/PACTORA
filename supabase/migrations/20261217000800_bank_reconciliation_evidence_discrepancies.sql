-- Bank reconciliation evidence and controlled discrepancy investigation.
-- Evidence reuses the private document vault; this migration never makes files public.
create unique index cash_reconciliation_lines_id_session_org_uidx
  on public.cash_reconciliation_lines(id, reconciliation_id, organization_id);

create table public.cash_reconciliation_evidence (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  reconciliation_id uuid not null,
  line_id uuid,
  document_version_id uuid not null,
  label text not null check (char_length(trim(label)) between 2 and 180),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint cash_reconciliation_evidence_session_fk
    foreign key (organization_id, reconciliation_id)
    references public.cash_reconciliations(organization_id, id) on delete restrict,
  constraint cash_reconciliation_evidence_line_fk
    foreign key (line_id, reconciliation_id, organization_id)
    references public.cash_reconciliation_lines(id, reconciliation_id, organization_id) on delete restrict,
  constraint cash_reconciliation_evidence_document_fk
    foreign key (document_version_id, organization_id)
    references public.document_versions(id, organization_id) on delete restrict,
  constraint cash_reconciliation_evidence_label_check check (length(trim(label)) between 2 and 180)
);
create unique index cash_reconciliation_evidence_version_target_uidx
  on public.cash_reconciliation_evidence(organization_id, reconciliation_id, coalesce(line_id, '00000000-0000-0000-0000-000000000000'::uuid), document_version_id);
create index cash_reconciliation_evidence_session_idx
  on public.cash_reconciliation_evidence(organization_id, reconciliation_id, created_at desc);

create table public.cash_reconciliation_discrepancies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  reconciliation_id uuid not null,
  line_id uuid,
  category text not null check (category in ('amount_difference','date_difference','unknown_movement','bank_fee','duplicate','other')),
  title text not null check (char_length(trim(title)) between 3 and 180),
  details text not null check (char_length(trim(details)) between 3 and 2000),
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolution_note text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  resolved_by uuid references auth.users(id) on delete restrict,
  resolved_at timestamptz,
  constraint cash_reconciliation_discrepancies_session_fk
    foreign key (organization_id, reconciliation_id)
    references public.cash_reconciliations(organization_id, id) on delete restrict,
  constraint cash_reconciliation_discrepancies_line_fk
    foreign key (line_id, reconciliation_id, organization_id)
    references public.cash_reconciliation_lines(id, reconciliation_id, organization_id) on delete restrict,
  constraint cash_reconciliation_discrepancies_resolution_shape check (
    (status = 'open' and resolution_note is null and resolved_by is null and resolved_at is null)
    or (status in ('resolved','dismissed') and resolution_note is not null
      and char_length(trim(resolution_note)) between 3 and 2000 and resolved_by is not null and resolved_at is not null)
  )
);
create index cash_reconciliation_discrepancies_session_idx
  on public.cash_reconciliation_discrepancies(organization_id, reconciliation_id, status, created_at desc);

alter table public.cash_reconciliation_evidence enable row level security;
alter table public.cash_reconciliation_discrepancies enable row level security;
create policy cash_reconciliation_evidence_manager_read on public.cash_reconciliation_evidence
  for select to authenticated using (public.can_manage_org(organization_id));
create policy cash_reconciliation_discrepancies_manager_read on public.cash_reconciliation_discrepancies
  for select to authenticated using (public.can_manage_org(organization_id));
revoke insert, update, delete on public.cash_reconciliation_evidence from anon, authenticated;
revoke insert, update, delete on public.cash_reconciliation_discrepancies from anon, authenticated;
grant select on public.cash_reconciliation_evidence, public.cash_reconciliation_discrepancies to authenticated;

create or replace function public.attach_cash_reconciliation_document(
  target_organization_id uuid,
  target_reconciliation_id uuid,
  target_line_id uuid,
  target_document_version_id uuid,
  target_label text
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare session_row public.cash_reconciliations%rowtype; evidence_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_label is null or char_length(trim(target_label)) not between 2 and 180 then
    raise exception 'Evidence label must contain 2 to 180 characters' using errcode='22023';
  end if;
  select * into session_row from public.cash_reconciliations
    where id=target_reconciliation_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Reconciliation not found' using errcode='P0002'; end if;
  if session_row.status <> 'open' then raise exception 'Closed reconciliation evidence is immutable' using errcode='55000'; end if;
  if target_line_id is not null and not exists (
    select 1 from public.cash_reconciliation_lines
    where id=target_line_id and reconciliation_id=target_reconciliation_id and organization_id=target_organization_id
  ) then raise exception 'Statement line not found' using errcode='23503'; end if;
  if not exists (
    select 1 from public.document_versions v
    join public.documents d on d.id=v.document_id and d.organization_id=v.organization_id
    where v.id=target_document_version_id and v.organization_id=target_organization_id
      and d.status='active' and d.archived_at is null
  ) then raise exception 'An active private document version in this organization is required' using errcode='23503'; end if;
  insert into public.cash_reconciliation_evidence(
    organization_id,reconciliation_id,line_id,document_version_id,label,created_by
  ) values(target_organization_id,target_reconciliation_id,target_line_id,target_document_version_id,trim(target_label),auth.uid())
  returning id into evidence_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_evidence_attached',
    'cash_reconciliation',target_reconciliation_id,
    jsonb_build_object('evidence_id',evidence_id,'line_id',target_line_id,'document_version_id',target_document_version_id));
  return evidence_id;
end;
$$;
revoke all on function public.attach_cash_reconciliation_document(uuid,uuid,uuid,uuid,text) from public,anon;
grant execute on function public.attach_cash_reconciliation_document(uuid,uuid,uuid,uuid,text) to authenticated;

create or replace function public.open_cash_reconciliation_discrepancy(
  target_organization_id uuid,
  target_reconciliation_id uuid,
  target_line_id uuid,
  target_category text,
  target_title text,
  target_details text
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare session_row public.cash_reconciliations%rowtype; discrepancy_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_category not in ('amount_difference','date_difference','unknown_movement','bank_fee','duplicate','other')
    or target_title is null or char_length(trim(target_title)) not between 3 and 180
    or target_details is null or char_length(trim(target_details)) not between 3 and 2000 then
    raise exception 'Invalid discrepancy details' using errcode='22023';
  end if;
  select * into session_row from public.cash_reconciliations
    where id=target_reconciliation_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Reconciliation not found' using errcode='P0002'; end if;
  if session_row.status <> 'open' then raise exception 'Closed reconciliation is immutable' using errcode='55000'; end if;
  if target_line_id is not null and not exists (
    select 1 from public.cash_reconciliation_lines
    where id=target_line_id and reconciliation_id=target_reconciliation_id and organization_id=target_organization_id
  ) then raise exception 'Statement line not found' using errcode='23503'; end if;
  insert into public.cash_reconciliation_discrepancies(
    organization_id,reconciliation_id,line_id,category,title,details,created_by
  ) values(target_organization_id,target_reconciliation_id,target_line_id,target_category,trim(target_title),trim(target_details),auth.uid())
  returning id into discrepancy_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_discrepancy_opened',
    'cash_reconciliation_discrepancy',discrepancy_id,
    jsonb_build_object('reconciliation_id',target_reconciliation_id,'line_id',target_line_id,'category',target_category));
  return discrepancy_id;
end;
$$;
revoke all on function public.open_cash_reconciliation_discrepancy(uuid,uuid,uuid,text,text,text) from public,anon;
grant execute on function public.open_cash_reconciliation_discrepancy(uuid,uuid,uuid,text,text,text) to authenticated;

create or replace function public.resolve_cash_reconciliation_discrepancy(
  target_organization_id uuid,
  target_discrepancy_id uuid,
  target_status text,
  target_resolution_note text
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare discrepancy_row public.cash_reconciliation_discrepancies%rowtype;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_status not in ('resolved','dismissed') or target_resolution_note is null
    or char_length(trim(target_resolution_note)) not between 3 and 2000 then
    raise exception 'A resolution or dismissal note is required' using errcode='22023';
  end if;
  select * into discrepancy_row from public.cash_reconciliation_discrepancies
    where id=target_discrepancy_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Discrepancy not found' using errcode='P0002'; end if;
  if discrepancy_row.status <> 'open' then raise exception 'Discrepancy is already closed' using errcode='55000'; end if;
  if exists (select 1 from public.cash_reconciliations r
    where r.id=discrepancy_row.reconciliation_id and r.organization_id=target_organization_id and r.status <> 'open') then
    raise exception 'Closed reconciliation is immutable' using errcode='55000';
  end if;
  update public.cash_reconciliation_discrepancies
    set status=target_status,resolution_note=trim(target_resolution_note),resolved_by=auth.uid(),resolved_at=now()
    where id=target_discrepancy_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_discrepancy_'||target_status,
    'cash_reconciliation_discrepancy',target_discrepancy_id,
    jsonb_build_object('reconciliation_id',discrepancy_row.reconciliation_id,'line_id',discrepancy_row.line_id));
  return target_discrepancy_id;
end;
$$;
revoke all on function public.resolve_cash_reconciliation_discrepancy(uuid,uuid,text,text) from public,anon;
grant execute on function public.resolve_cash_reconciliation_discrepancy(uuid,uuid,text,text) to authenticated;
