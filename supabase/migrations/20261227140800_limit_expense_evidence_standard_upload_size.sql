-- Keep receipt evidence on the standard upload path; larger uploads can use TUS later.
update storage.buckets
set file_size_limit = 6291456
where id = 'pactora-expense-evidence';

alter table public.expense_attachments
  drop constraint if exists expense_attachments_size;
alter table public.expense_attachments
  add constraint expense_attachments_size check (byte_size between 1 and 6291456);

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
    or target_byte_size not between 1 and 6291456
    or target_checksum_sha256 !~ '^[a-f0-9]{64}$'
    or target_storage_path !~ (
      '^' || target_organization_id::text || '/' || target_expense_id::text ||
      '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$'
    ) then
    raise exception 'Invalid expense attachment metadata' using errcode = '22023';
  end if;
  perform 1 from public.expenses
  where id = target_expense_id and organization_id = target_organization_id
    and status <> 'void' and archived_at is null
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
    jsonb_build_object('expense_id', target_expense_id, 'mime_type', target_mime_type,
      'byte_size', target_byte_size, 'checksum_sha256', target_checksum_sha256)
  );
  return attachment_id;
end;
$$;
revoke all on function public.register_expense_attachment(uuid,uuid,text,text,text,bigint,text) from public, anon;
grant execute on function public.register_expense_attachment(uuid,uuid,text,text,text,bigint,text) to authenticated;
