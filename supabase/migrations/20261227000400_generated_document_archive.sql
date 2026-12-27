-- Private, organization-scoped archive of the exact PDFs emitted by the document engine.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'organization-generated-documents',
  'organization-generated-documents',
  false,
  20971520,
  array['application/pdf']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table public.organization_generated_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  sales_document_id uuid not null,
  generated_by uuid references auth.users(id) on delete set null,
  document_number text not null check (char_length(document_number) between 1 and 120),
  template_category text not null check (template_category in ('invoice','receipt','quote','purchase_order','deposit_slip','voucher','coupon','administrative','delivery_note')),
  template_id text not null check (char_length(template_id) between 1 and 100),
  template_updated_at timestamptz,
  storage_path text not null unique,
  filename text not null check (char_length(filename) between 1 and 180),
  mime_type text not null default 'application/pdf' check (mime_type = 'application/pdf'),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  constraint organization_generated_documents_storage_path_scope
    check (storage_path ~ ('^' || organization_id::text || '/' || sales_document_id::text || '/[0-9a-f-]{36}[.]pdf$'))
);

create index organization_generated_documents_history_idx
  on public.organization_generated_documents (organization_id, sales_document_id, created_at desc);

alter table public.organization_generated_documents enable row level security;
revoke all on public.organization_generated_documents from public, anon;
grant select, insert on public.organization_generated_documents to authenticated;

create policy organization_generated_documents_read_members
  on public.organization_generated_documents for select to authenticated
  using (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_generated_documents.organization_id
        and m.user_id = auth.uid() and m.status = 'active'
    )
  );

create policy organization_generated_documents_insert_members
  on public.organization_generated_documents for insert to authenticated
  with check (
    generated_by = auth.uid()
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_generated_documents.organization_id
        and m.user_id = auth.uid() and m.status = 'active'
    )
  );

revoke update, delete on public.organization_generated_documents from authenticated;

drop policy if exists "Members can read private generated organization documents" on storage.objects;
create policy "Members can read private generated organization documents"
on storage.objects for select to authenticated
using (
  bucket_id = 'organization-generated-documents'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid() and m.status = 'active'
  )
);

drop policy if exists "Members can archive generated organization documents" on storage.objects;
create policy "Members can archive generated organization documents"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'organization-generated-documents'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid() and m.status = 'active'
  )
);

drop policy if exists "Managers can delete generated organization documents" on storage.objects;
create policy "Managers can delete generated organization documents"
on storage.objects for delete to authenticated
using (
  bucket_id = 'organization-generated-documents'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);
