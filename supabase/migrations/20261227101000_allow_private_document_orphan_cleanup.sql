-- Allow cleanup of failed private document uploads without weakening immutability.
-- An object can be deleted only while it has no document_versions ledger row.
drop policy if exists "pactora_document_objects_delete_unregistered_uploads" on storage.objects;
create policy "pactora_document_objects_delete_unregistered_uploads"
on storage.objects for delete to authenticated
using (
  bucket_id = 'pactora-private-documents'
  and array_length(storage.foldername(name), 1) = 3
  and exists (
    select 1 from public.documents d
    where d.organization_id::text = (storage.foldername(name))[1]
      and d.id::text = (storage.foldername(name))[2]
      and d.status = 'active'
      and public.is_org_member(d.organization_id)
  )
  and not exists (
    select 1 from public.document_versions v
    where v.storage_path = storage.objects.name
  )
);
