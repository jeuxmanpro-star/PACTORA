-- Make folder UUID checks total: malformed object names must never cause cast errors.
drop policy if exists expense_evidence_storage_select on storage.objects;
drop policy if exists expense_evidence_storage_insert on storage.objects;
drop policy if exists expense_evidence_storage_delete_orphans on storage.objects;

create policy expense_evidence_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'pactora-expense-evidence'
    and case
      when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_org_member(split_part(name, '/', 1)::uuid)
      else false
    end
  );

create policy expense_evidence_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'pactora-expense-evidence'
    and case
      when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       and split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.can_edit_org(split_part(name, '/', 1)::uuid)
        and exists (
          select 1 from public.expenses e
          where e.organization_id = split_part(name, '/', 1)::uuid
            and e.id = split_part(name, '/', 2)::uuid
            and e.status <> 'void'
            and e.archived_at is null
        )
      else false
    end
  );

create policy expense_evidence_storage_delete_orphans
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'pactora-expense-evidence'
    and case
      when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.can_edit_org(split_part(name, '/', 1)::uuid)
        and not exists (
          select 1 from public.expense_attachments a
          where a.storage_path = storage.objects.name
        )
      else false
    end
  );
