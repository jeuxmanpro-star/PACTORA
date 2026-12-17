-- Owner-scoped folders and tags for the personal document vault.
create table public.personal_document_folders (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 64),
  color text not null default 'slate' check (color in ('slate','red','orange','amber','green','teal','blue','indigo','violet','pink')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id, owner_user_id)
);
create unique index personal_document_folders_owner_name_idx
  on public.personal_document_folders(owner_user_id, lower(name));

create table public.personal_document_tags (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 32),
  color text not null default 'slate' check (color in ('slate','red','orange','amber','green','teal','blue','indigo','violet','pink')),
  created_at timestamptz not null default now(),
  unique(id, owner_user_id)
);
create unique index personal_document_tags_owner_name_idx
  on public.personal_document_tags(owner_user_id, lower(name));

alter table public.personal_documents
  add column folder_id uuid references public.personal_document_folders(id) on delete set null;
create index personal_documents_owner_folder_idx
  on public.personal_documents(owner_user_id, folder_id, updated_at desc)
  where status in ('active','archived');

create table public.personal_document_tag_assignments (
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.personal_documents(id) on delete cascade,
  tag_id uuid not null references public.personal_document_tags(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(document_id, tag_id)
);
create index personal_document_tag_assignments_owner_tag_idx
  on public.personal_document_tag_assignments(owner_user_id, tag_id, document_id);

alter table public.personal_document_folders enable row level security;
alter table public.personal_document_tags enable row level security;
alter table public.personal_document_tag_assignments enable row level security;

grant select, insert, update, delete on public.personal_document_folders to authenticated;
grant select, insert, update, delete on public.personal_document_tags to authenticated;
grant select on public.personal_document_tag_assignments to authenticated;

create policy personal_document_folders_owner_all on public.personal_document_folders
for all to authenticated using (owner_user_id = auth.uid())
with check (owner_user_id = auth.uid());
create policy personal_document_tags_owner_all on public.personal_document_tags
for all to authenticated using (owner_user_id = auth.uid())
with check (owner_user_id = auth.uid());
create policy personal_document_tag_assignments_owner_select on public.personal_document_tag_assignments
for select to authenticated using (owner_user_id = auth.uid());

create or replace function public.guard_personal_document_folder_owner()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if new.folder_id is not null and not exists (
    select 1 from public.personal_document_folders f
    where f.id = new.folder_id and f.owner_user_id = new.owner_user_id
  ) then
    raise exception 'Personal folder belongs to another owner' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_personal_document_folder_owner() from public, anon, authenticated, service_role;
create trigger personal_document_folder_owner_guard
before insert or update of folder_id, owner_user_id on public.personal_documents
for each row execute function public.guard_personal_document_folder_owner();

create or replace function public.guard_personal_document_tag_assignment()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from public.personal_documents d
    where d.id = new.document_id and d.owner_user_id = new.owner_user_id
      and d.status in ('active','archived'))
    or not exists (select 1 from public.personal_document_tags t
    where t.id = new.tag_id and t.owner_user_id = new.owner_user_id) then
    raise exception 'Personal tag assignment crosses owner boundary or targets unavailable document'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_personal_document_tag_assignment() from public, anon, authenticated, service_role;
create trigger personal_document_tag_assignment_guard
before insert or update on public.personal_document_tag_assignments
for each row execute function public.guard_personal_document_tag_assignment();

create or replace function public.organize_personal_document(
  p_document_id uuid,
  p_folder_id uuid,
  p_tag_ids uuid[]
)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid := auth.uid();
  v_tag_count integer;
begin
  if v_owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_tag_ids is null or cardinality(p_tag_ids) > 20 then
    raise exception 'At most 20 tags may be assigned' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_tag_ids) id group by id having count(*) > 1) then
    raise exception 'Duplicate tag identifiers are not allowed' using errcode = '22023';
  end if;
  perform 1 from public.personal_documents d
    where d.id = p_document_id and d.owner_user_id = v_owner
      and d.status in ('active','archived') for update;
  if not found then
    raise exception 'Personal document unavailable' using errcode = '42501';
  end if;
  if p_folder_id is not null and not exists (
    select 1 from public.personal_document_folders f
    where f.id = p_folder_id and f.owner_user_id = v_owner
  ) then
    raise exception 'Personal folder unavailable' using errcode = '42501';
  end if;
  select count(*) into v_tag_count from public.personal_document_tags t
    where t.owner_user_id = v_owner and t.id = any(p_tag_ids);
  if v_tag_count <> cardinality(p_tag_ids) then
    raise exception 'One or more personal tags are unavailable' using errcode = '42501';
  end if;
  update public.personal_documents set folder_id = p_folder_id
    where id = p_document_id and owner_user_id = v_owner;
  delete from public.personal_document_tag_assignments
    where document_id = p_document_id and owner_user_id = v_owner;
  insert into public.personal_document_tag_assignments(owner_user_id,document_id,tag_id)
    select v_owner,p_document_id,id from unnest(p_tag_ids) id;
end;
$$;
revoke all on function public.organize_personal_document(uuid,uuid,uuid[]) from public, anon;
grant execute on function public.organize_personal_document(uuid,uuid,uuid[]) to authenticated;

-- Folder membership is writable only through the owner-checking organization RPC.
revoke update(folder_id) on public.personal_documents from authenticated;

do $$
begin
  if has_table_privilege('authenticated','public.personal_documents','UPDATE') then
    raise exception 'Personal document table-level UPDATE must remain revoked';
  end if;
  if has_column_privilege('authenticated','public.personal_documents','folder_id','UPDATE') then
    raise exception 'Folder assignment must use the guarded organization RPC';
  end if;
  if not has_function_privilege('authenticated','public.organize_personal_document(uuid,uuid,uuid[])','EXECUTE') then
    raise exception 'Authenticated owners must be able to organize their own documents';
  end if;
end;
$$;
