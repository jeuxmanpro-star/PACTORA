-- Permit authenticated organization managers to upload a newly rendered stamp output
-- beneath an existing document. The immutable version registration RPC remains the
-- only way to make the object visible through the document download policy.
create or replace function public.can_upload_stamp_output(
  target_organization_id uuid,
  target_document_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1
    from public.documents d
    join public.organization_memberships m
      on m.organization_id = d.organization_id
    where d.id = target_document_id
      and d.organization_id = target_organization_id
      and d.status = 'active'
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner','admin','manager')
  );
$function$;

revoke all on function public.can_upload_stamp_output(uuid,uuid) from public, anon;
grant execute on function public.can_upload_stamp_output(uuid,uuid) to authenticated;

drop policy if exists pactora_document_stamp_outputs_insert_managers on storage.objects;
create policy pactora_document_stamp_outputs_insert_managers
on storage.objects for insert to authenticated
with check (
  bucket_id = 'pactora-private-documents'
  and array_length(storage.foldername(name), 1) = 3
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]+\.pdf$'
  and public.can_upload_stamp_output(
    (storage.foldername(name))[1]::uuid,
    (storage.foldername(name))[2]::uuid
  )
);
