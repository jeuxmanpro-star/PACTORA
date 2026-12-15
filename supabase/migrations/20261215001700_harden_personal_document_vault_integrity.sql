-- Harden the personal vault's integrity boundary.
-- Only trusted server code may create version ledger rows: the checksum is computed
-- after reading the uploaded bytes and must never be client supplied.
revoke insert on public.personal_document_versions from anon, authenticated;
grant insert on public.personal_document_versions to service_role;

-- Archiving is non-destructive: owners retain access to already-registered objects.
-- Unregistered uploads remain unreadable because the version join is still required.
drop policy if exists pactora_personal_objects_select_registered_owner on storage.objects;
create policy pactora_personal_objects_select_registered_owner on storage.objects
for select to authenticated using (
  bucket_id = 'pactora-personal-documents'
  and exists (
    select 1
    from public.personal_document_versions v
    join public.personal_documents d
      on d.id = v.document_id
     and d.owner_user_id = v.owner_user_id
    where v.storage_path = storage.objects.name
      and v.owner_user_id::text = (storage.foldername(storage.objects.name))[1]
      and v.owner_user_id = auth.uid()
  )
);
