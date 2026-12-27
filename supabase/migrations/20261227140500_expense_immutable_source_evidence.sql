-- Immutable source evidence for supplier expenses (original receipt / invoice).
-- Files stay in a private bucket; metadata is registered through a tenant-checked RPC.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pactora-expense-evidence',
  'pactora-expense-evidence',
  false,
  12582912,
  array['image/jpeg','image/png','image/webp','application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table public.expense_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  expense_id uuid not null,
  storage_path text not null unique,
  original_filename text not null,
  mime_type text not null,
  byte_size bigint not null,
  checksum_sha256 text not null,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint expense_attachments_expense_org_fk
    foreign key (expense_id, organization_id)
    references public.expenses(id, organization_id) on delete restrict,
  constraint expense_attachments_filename check (
    char_length(trim(original_filename)) between 1 and 180
  ),
  constraint expense_attachments_mime check (
    mime_type in ('image/jpeg','image/png','image/webp','application/pdf')
  ),
  constraint expense_attachments_size check (byte_size between 1 and 12582912),
  constraint expense_attachments_checksum check (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint expense_attachments_path check (
    storage_path ~ (
      '^' || organization_id::text || '/' || expense_id::text ||
      '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$'
    )
  )
);

create index expense_attachments_expense_idx
  on public.expense_attachments (organization_id, expense_id, created_at desc);

alter table public.expense_attachments enable row level security;
grant select on public.expense_attachments to authenticated;

create policy expense_attachments_select_members
  on public.expense_attachments
  for select to authenticated
  using (public.is_org_member(organization_id));

create or replace function public.register_expense_attachment(
  target_organization_id uuid,
  target_expense_id uuid,
  target_storage_path text,
  target_original_filename text,
  target_mime_type text,
  target_byte_size bigint,
  target_checksum_sha256 text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare attachment_id uuid;
begin
  if auth.uid() is null or not public.can_edit_org(target_organization_id) then
    raise exception 'An editable organization role is required' using errcode = '42501';
  end if;

  if target_original_filename is null
    or char_length(trim(target_original_filename)) not between 1 and 180
    or target_mime_type not in ('image/jpeg','image/png','image/webp','application/pdf')
    or target_byte_size not between 1 and 12582912
    or target_checksum_sha256 !~ '^[a-f0-9]{64}$'
    or target_storage_path !~ (
      '^' || target_organization_id::text || '/' || target_expense_id::text ||
      '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$'
    ) then
    raise exception 'Invalid expense attachment metadata' using errcode = '22023';
  end if;

  perform 1 from public.expenses
  where id = target_expense_id
    and organization_id = target_organization_id
    and status <> 'void'
    and archived_at is null
  for key share;
  if not found then
    raise exception 'Expense not found or unavailable for evidence' using errcode = 'P0002';
  end if;

  insert into public.expense_attachments (
    organization_id, expense_id, storage_path, original_filename,
    mime_type, byte_size, checksum_sha256, uploaded_by
  ) values (
    target_organization_id, target_expense_id, target_storage_path,
    trim(target_original_filename), target_mime_type, target_byte_size,
    target_checksum_sha256, auth.uid()
  ) returning id into attachment_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'expense.attachment_added',
    'expense_attachment', attachment_id,
    jsonb_build_object(
      'expense_id', target_expense_id,
      'mime_type', target_mime_type,
      'byte_size', target_byte_size,
      'checksum_sha256', target_checksum_sha256
    )
  );

  return attachment_id;
end;
$$;

revoke all on function public.register_expense_attachment(uuid,uuid,text,text,text,bigint,text) from public, anon;
grant execute on function public.register_expense_attachment(uuid,uuid,text,text,text,bigint,text) to authenticated;

create or replace function public.guard_expense_attachment_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Expense evidence is append-only' using errcode = '23514';
end;
$$;
revoke all on function public.guard_expense_attachment_immutable() from public;
create trigger expense_attachments_immutable
before update or delete on public.expense_attachments
for each row execute function public.guard_expense_attachment_immutable();

create policy expense_evidence_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'pactora-expense-evidence'
    and public.is_org_member(((storage.foldername(name))[1])::uuid)
  );

create policy expense_evidence_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'pactora-expense-evidence'
    and public.can_edit_org(((storage.foldername(name))[1])::uuid)
    and exists (
      select 1 from public.expenses e
      where e.organization_id = ((storage.foldername(name))[1])::uuid
        and e.id = ((storage.foldername(name))[2])::uuid
        and e.status <> 'void'
        and e.archived_at is null
    )
  );
