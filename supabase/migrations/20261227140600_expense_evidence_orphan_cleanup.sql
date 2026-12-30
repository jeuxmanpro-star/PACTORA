-- Permit cleanup of failed uploads only; registered evidence remains immutable.
create policy expense_evidence_storage_delete_orphans
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'pactora-expense-evidence'
    and public.can_edit_org(((storage.foldername(name))[1])::uuid)
    and not exists (
      select 1 from public.expense_attachments a
      where a.storage_path = storage.objects.name
    )
  );
