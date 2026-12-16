-- Link private vault files to commercial sales documents without copying or mutating either record.
-- Relationships are append-only; document archival suspends downloads but preserves history.

create table public.sales_document_files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  sales_document_id uuid not null,
  document_id uuid not null,
  relation_type text not null default 'supporting'
    check (relation_type in ('supporting','signed_copy','delivery_proof','customer_attachment','other')),
  label text not null check (char_length(btrim(label)) between 2 and 160),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint sales_document_files_sales_fk
    foreign key (sales_document_id, organization_id)
    references public.sales_documents(id, organization_id) on delete restrict,
  constraint sales_document_files_document_fk
    foreign key (document_id, organization_id)
    references public.documents(id, organization_id) on delete restrict,
  constraint sales_document_files_unique
    unique (sales_document_id, document_id, relation_type)
);
create index sales_document_files_sales_idx
  on public.sales_document_files(organization_id, sales_document_id, created_at desc);
create index sales_document_files_document_idx
  on public.sales_document_files(organization_id, document_id, created_at desc);

alter table public.sales_document_files enable row level security;
revoke all on public.sales_document_files from anon, authenticated;
grant select on public.sales_document_files to authenticated;
create policy sales_document_files_select_members on public.sales_document_files
for select to authenticated using (public.is_org_member(organization_id));

create or replace function public.guard_sales_document_file_link_immutable()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Sales document file relationships are append-only' using errcode = '23514';
end;
$$;
revoke all on function public.guard_sales_document_file_link_immutable() from public;
create trigger sales_document_files_immutable
before update or delete on public.sales_document_files
for each row execute function public.guard_sales_document_file_link_immutable();

create or replace function public.link_private_file_to_sales_document(
  target_organization_id uuid,
  target_sales_document_id uuid,
  target_document_id uuid,
  target_relation_type text,
  target_label text
)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  linked_id uuid;
  document_status text;
  sales_status text;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to link private files to sales documents' using errcode = '42501';
  end if;
  if target_relation_type not in ('supporting','signed_copy','delivery_proof','customer_attachment','other')
     or target_label is null or char_length(btrim(target_label)) not between 2 and 160 then
    raise exception 'Invalid private file relationship details' using errcode = '22023';
  end if;

  -- Lock both parents so archival/void transitions cannot race eligibility checks.
  select d.status into document_status
  from public.documents d
  where d.id = target_document_id and d.organization_id = target_organization_id
  for share;
  if not found or document_status <> 'active' then
    raise exception 'The private document must be active and belong to this organization' using errcode = '23503';
  end if;
  if not exists (
    select 1 from public.document_versions v
    where v.document_id = target_document_id and v.organization_id = target_organization_id
  ) then
    raise exception 'The private document must have at least one registered version' using errcode = '23514';
  end if;

  select d.status into sales_status
  from public.sales_documents d
  where d.id = target_sales_document_id and d.organization_id = target_organization_id
  for share;
  if not found or sales_status = 'void' then
    raise exception 'The sales document must exist, be active and belong to this organization' using errcode = '23503';
  end if;

  insert into public.sales_document_files(
    organization_id, sales_document_id, document_id, relation_type, label, created_by
  ) values (
    target_organization_id, target_sales_document_id, target_document_id,
    target_relation_type, btrim(target_label), actor_id
  )
  on conflict (sales_document_id, document_id, relation_type) do nothing
  returning id into linked_id;

  if linked_id is null then
    select id into linked_id from public.sales_document_files
    where organization_id = target_organization_id
      and sales_document_id = target_sales_document_id
      and document_id = target_document_id
      and relation_type = target_relation_type;
    return linked_id;
  end if;

  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    target_organization_id, actor_id, 'sales_document.file_linked', 'sales_document_file', linked_id,
    jsonb_build_object(
      'sales_document_id', target_sales_document_id,
      'document_id', target_document_id,
      'relation_type', target_relation_type
    )
  );
  return linked_id;
end;
$$;
revoke all on function public.link_private_file_to_sales_document(uuid,uuid,uuid,text,text) from public;
grant execute on function public.link_private_file_to_sales_document(uuid,uuid,uuid,text,text) to authenticated;
