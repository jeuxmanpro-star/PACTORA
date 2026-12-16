-- Owner-visible, append-only verification history for immutable personal document versions.
alter table public.personal_document_versions
  add constraint personal_document_versions_integrity_scope_unique
  unique (id, owner_user_id, document_id);

create table public.personal_document_integrity_checks (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  document_id uuid not null references public.personal_documents(id) on delete restrict,
  version_id uuid not null,
  constraint personal_document_integrity_version_scope_fk
    foreign key (version_id, owner_user_id, document_id)
    references public.personal_document_versions(id, owner_user_id, document_id)
    on delete restrict,
  result text not null check (result in ('verified','checksum_mismatch','size_mismatch','storage_error')),
  expected_checksum_sha256 text not null check (expected_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  actual_checksum_sha256 text check (actual_checksum_sha256 is null or actual_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  expected_byte_size bigint not null check (expected_byte_size > 0 and expected_byte_size <= 52428800),
  actual_byte_size bigint check (actual_byte_size is null or actual_byte_size >= 0),
  checked_at timestamptz not null default now(),
  constraint personal_document_integrity_result_shape check (
    (result = 'verified'
      and actual_checksum_sha256 = expected_checksum_sha256
      and actual_byte_size = expected_byte_size)
    or (result = 'checksum_mismatch'
      and actual_checksum_sha256 is not null
      and actual_checksum_sha256 <> expected_checksum_sha256
      and actual_byte_size = expected_byte_size)
    or (result = 'size_mismatch'
      and actual_byte_size is not null
      and actual_byte_size <> expected_byte_size)
    or (result = 'storage_error'
      and actual_checksum_sha256 is null
      and actual_byte_size is null)
  )
);

create index personal_document_integrity_owner_document_idx
  on public.personal_document_integrity_checks(owner_user_id,document_id,checked_at desc);
create index personal_document_integrity_version_idx
  on public.personal_document_integrity_checks(owner_user_id,version_id,checked_at desc);

alter table public.personal_document_integrity_checks enable row level security;
revoke all on public.personal_document_integrity_checks from public, anon, authenticated, service_role;
grant select on public.personal_document_integrity_checks to authenticated;
grant insert on public.personal_document_integrity_checks to service_role;

create policy personal_document_integrity_select_owner
on public.personal_document_integrity_checks
for select to authenticated
using (owner_user_id = auth.uid());

-- Verification history is append-only: service_role receives INSERT only, never UPDATE/DELETE.


create or replace function public.guard_personal_document_integrity_check_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Trusted service role required for integrity check registration'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.version_id::text, 0));
  if exists (
    select 1
    from public.personal_document_integrity_checks c
    where c.version_id = new.version_id
      and c.checked_at > now() - interval '30 seconds'
  ) then
    raise exception 'This version was checked recently; retry after the cooldown'
      using errcode = '55P03';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_personal_document_integrity_check_insert() from public, anon, authenticated, service_role;
create trigger personal_document_integrity_checks_guard_insert
before insert on public.personal_document_integrity_checks
for each row execute function public.guard_personal_document_integrity_check_insert();
