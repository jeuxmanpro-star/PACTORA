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
    'pactora-private-stamps',
    'organization-brand-assets',
    'organization-generated-documents'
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

  -- Organization-level asset buckets must keep their narrow per-bucket upload limits.
  if not exists (
    select 1 from storage.buckets b
    where b.id = 'organization-brand-assets'
      and b.public = false
      and b.file_size_limit = 8388608
      and cardinality(b.allowed_mime_types) = 5
      and b.allowed_mime_types @> array['image/png','image/jpeg','image/webp','application/pdf','application/json']::text[]
  ) then
    raise exception 'Organization brand asset bucket must remain private, limited to 8 MiB and its reviewed MIME allowlist';
  end if;

  if not exists (
    select 1 from storage.buckets b
    where b.id = 'organization-generated-documents'
      and b.public = false
      and b.file_size_limit = 20971520
      and b.allowed_mime_types = array['application/pdf']::text[]
  ) then
    raise exception 'Generated organization documents must remain private, PDF-only and limited to 20 MiB';
  end if;

  -- Each organization bucket has member-read and role-scoped write/delete policies.
  if exists (
    select expected.policy_name
    from (values
      ('Members can read private organization brand assets'),
      ('Managers can upload private organization brand assets'),
      ('Managers can delete private organization brand assets'),
      ('Members can read private generated organization documents'),
      ('Members can archive generated organization documents'),
      ('Managers can delete generated organization documents')
    ) as expected(policy_name)
    where not exists (
      select 1 from pg_policies p
      where p.schemaname = 'storage'
        and p.tablename = 'objects'
        and p.policyname = expected.policy_name
        and p.roles @> array['authenticated']::name[]
        and (
          coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')
        ) like '%organization_memberships%'
    )
  ) then
    raise exception 'An organization Storage policy is missing or no longer scoped to active organization membership';
  end if;

  if exists (
    select 1 from pg_policies p
    where p.schemaname = 'storage'
      and p.tablename = 'objects'
      and p.roles @> array['anon']::name[]
      and (
        coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')
      ) ilike any (array['%organization-brand-assets%','%organization-generated-documents%'])
  ) then
    raise exception 'Anonymous access must not be granted to organization Storage buckets';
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
          '%pactora-private-stamps%', '%organization-brand-assets%',
          '%organization-generated-documents%'
        ])
        or coalesce(p.with_check, '') ilike any (array[
          '%pactora-expense-evidence%', '%pactora-marketplace-pacts%',
          '%pactora-personal-documents%', '%pactora-private-documents%',
          '%pactora-private-stamps%', '%organization-brand-assets%',
          '%organization-generated-documents%'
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
          '%pactora-private-stamps%', '%organization-brand-assets%',
          '%organization-generated-documents%'
        ])
        or coalesce(p.with_check, '') ilike any (array[
          '%pactora-expense-evidence%', '%pactora-marketplace-pacts%',
          '%pactora-personal-documents%', '%pactora-private-documents%',
          '%pactora-private-stamps%', '%organization-brand-assets%',
          '%organization-generated-documents%'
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
          '%pactora-private-stamps%', '%organization-brand-assets%',
          '%organization-generated-documents%'
        ])
        or coalesce(p.with_check, '') ilike any (array[
          '%pactora-expense-evidence%', '%pactora-marketplace-pacts%',
          '%pactora-personal-documents%', '%pactora-private-documents%',
          '%pactora-private-stamps%', '%organization-brand-assets%',
          '%organization-generated-documents%'
        ])
      )
      and not (
        coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')
      ) ~ 'bucket_id = ''(pactora-[a-z-]+|organization-[a-z-]+)'''
  ) then
    raise exception 'A PACTORA Storage policy is missing an explicit bucket_id predicate';
  end if;
end;
$storage_policy_contract$;

\echo "PACTORA private Storage bucket and policy catalog assertions passed."
