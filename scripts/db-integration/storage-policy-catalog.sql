\set ON_ERROR_STOP on

-- Every first-party private bucket must stay private. Storage policies are a
-- separate authorization layer from table RLS and must be explicitly scoped.
do $storage_policy_contract$
declare
  expected_buckets text[] := array[
    'pactora-expense-evidence',
    'pactora-marketplace-pacts',
    'pactora-personal-documents',
    'pactora-private-documents',
    'pactora-private-stamps'
  ];
  missing_buckets text[];
begin
  select array_agg(expected_bucket order by expected_bucket)
    into missing_buckets
  from unnest(expected_buckets) as expected_bucket
  where not exists (
    select 1 from storage.buckets b
    where b.id = expected_bucket and b.public = false
  );

  if missing_buckets is not null then
    raise exception 'Expected private Storage buckets are missing or public: %', missing_buckets;
  end if;

  if exists (
    select 1
    from pg_policies p
    where p.schemaname = 'storage'
      and p.tablename = 'objects'
      and p.roles @> array['anon']::name[]
      and (
        p.cmd <> 'INSERT'
        or p.policyname <> 'pactora_supplier_rfq_attachment_upload_anon'
      )
      and (
        coalesce(p.qual, '') ilike any (array[
          '%pactora-expense-evidence%', '%pactora-marketplace-pacts%',
          '%pactora-personal-documents%', '%pactora-private-documents%',
          '%pactora-private-stamps%'
        ])
        or coalesce(p.with_check, '') ilike any (array[
          '%pactora-expense-evidence%', '%pactora-marketplace-pacts%',
          '%pactora-personal-documents%', '%pactora-private-documents%',
          '%pactora-private-stamps%'
        ])
      )
  ) then
    raise exception 'Unexpected anonymous Storage access exists for a PACTORA private bucket';
  end if;

  if not exists (
    select 1 from pg_policies p
    where p.schemaname = 'storage'
      and p.tablename = 'objects'
      and p.policyname = 'pactora_supplier_rfq_attachment_upload_anon'
      and p.cmd = 'INSERT'
      and p.roles @> array['anon']::name[]
      and coalesce(p.with_check, '') like '%pactora-private-documents%'
      and coalesce(p.with_check, '') like '%can_upload_supplier_rfq_object%'
  ) then
    raise exception 'The narrowly-scoped one-time supplier RFQ upload capability is missing';
  end if;

  if exists (
    select 1 from pg_policies p
    where p.schemaname = 'storage'
      and p.tablename = 'objects'
      and p.cmd = 'UPDATE'
      and (
        coalesce(p.qual, '') ilike any (array[
          '%pactora-expense-evidence%', '%pactora-marketplace-pacts%',
          '%pactora-personal-documents%', '%pactora-private-documents%',
          '%pactora-private-stamps%'
        ])
        or coalesce(p.with_check, '') ilike any (array[
          '%pactora-expense-evidence%', '%pactora-marketplace-pacts%',
          '%pactora-personal-documents%', '%pactora-private-documents%',
          '%pactora-private-stamps%'
        ])
      )
  ) then
    raise exception 'Unexpected Storage object UPDATE policy exists for a PACTORA private bucket';
  end if;

  -- Every policy touching a PACTORA bucket must bind to that exact bucket.
  if exists (
    select 1
    from pg_policies p
    where p.schemaname = 'storage'
      and p.tablename = 'objects'
      and (
        coalesce(p.qual, '') ilike any (array[
          '%pactora-expense-evidence%', '%pactora-marketplace-pacts%',
          '%pactora-personal-documents%', '%pactora-private-documents%',
          '%pactora-private-stamps%'
        ])
        or coalesce(p.with_check, '') ilike any (array[
          '%pactora-expense-evidence%', '%pactora-marketplace-pacts%',
          '%pactora-personal-documents%', '%pactora-private-documents%',
          '%pactora-private-stamps%'
        ])
      )
      and not (
        coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')
      ) ~ 'bucket_id = ''pactora-[a-z-]+'''
  ) then
    raise exception 'A PACTORA Storage policy is missing an explicit bucket_id predicate';
  end if;
end;
$storage_policy_contract$;

\echo "PACTORA private Storage bucket and policy catalog assertions passed."
