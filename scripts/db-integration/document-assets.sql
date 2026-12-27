\set ON_ERROR_STOP on

select id as asset_test_org from public.organizations
where slug = 'pactora-test-org' \gset

-- The organization bucket must remain private and constrain stored formats and size.
select 1 / case when count(*) = 1
  and bool_and(public = false)
  and bool_and(file_size_limit = 8388608)
  and bool_and(allowed_mime_types @> array['image/png','image/jpeg','image/webp','application/pdf','application/json']::text[])
then 1 else 0 end
from storage.buckets where id = 'organization-brand-assets';

-- Owner uploads a logo and registers its metadata under the same organization path.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select '90000000-0000-4000-8000-000000000001'::uuid as asset_test_id \gset
select set_config('pactora.test.asset_org', :'asset_test_org', false);
select set_config('pactora.test.asset_id', :'asset_test_id', false);
select :'asset_test_org' || '/' || :'asset_test_id' || '.png' as asset_test_path \gset

insert into storage.objects (bucket_id, name)
values ('organization-brand-assets', :'asset_test_path');

insert into public.organization_document_assets (
  id, organization_id, display_name, category, storage_path,
  mime_type, size_bytes, created_by
) values (
  :'asset_test_id', :'asset_test_org', 'PACTORA Logo', 'logo',
  :'asset_test_path', 'image/png', 4096, auth.uid()
);

-- Native Image Studio projects are stored as private JSON assets under the same organization.
select '90000000-0000-4000-8000-000000000002'::uuid as asset_project_id \gset
select :'asset_test_org' || '/' || :'asset_project_id' || '.json' as asset_project_path \gset
insert into storage.objects (bucket_id, name)
values ('organization-brand-assets', :'asset_project_path');
insert into public.organization_document_assets (
  id, organization_id, display_name, category, storage_path,
  mime_type, size_bytes, created_by
) values (
  :'asset_project_id', :'asset_test_org', 'Projet Image Studio', 'project',
  :'asset_project_path', 'application/json', 8192, auth.uid()
);

-- Native Logo Studio projects use a distinct category so they never appear as image-editor scenes.
select '90000000-0000-4000-8000-000000000004'::uuid as asset_logo_project_id \\gset
select :'asset_test_org' || '/' || :'asset_logo_project_id' || '.json' as asset_logo_project_path \\gset
insert into storage.objects (bucket_id, name)
values ('organization-brand-assets', :'asset_logo_project_path');
insert into public.organization_document_assets (
  id, organization_id, display_name, category, storage_path,
  mime_type, size_bytes, created_by
) values (
  :'asset_logo_project_id', :'asset_test_org', 'Projet Logo Studio', 'logo_project',
  :'asset_logo_project_path', 'application/json', 8192, auth.uid()
);

-- Raster backgrounds must remain valid after adding the native JSON project category.
select '90000000-0000-4000-8000-000000000003'::uuid as asset_background_id \gset
select :'asset_test_org' || '/' || :'asset_background_id' || '.png' as asset_background_path \gset
insert into storage.objects (bucket_id, name)
values ('organization-brand-assets', :'asset_background_path');
insert into public.organization_document_assets (
  id, organization_id, display_name, category, storage_path,
  mime_type, size_bytes, created_by
) values (
  :'asset_background_id', :'asset_test_org', 'Fond PNG', 'background',
  :'asset_background_path', 'image/png', 4096, auth.uid()
);

-- Active members can read metadata and signed-object source rows.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.organization_document_assets where id = :'asset_test_id';
select 1 / case when count(*) = 1 then 1 else 0 end
from public.organization_document_assets where id = :'asset_project_id';
select 1 / case when count(*) = 1 then 1 else 0 end
from public.organization_document_assets where id = :'asset_background_id';
select 1 / case when count(*) = 1 then 1 else 0 end
from public.organization_document_assets where id = :'asset_logo_project_id';
select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects where bucket_id = 'organization-brand-assets' and name = :'asset_test_path';
select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects where bucket_id = 'organization-brand-assets' and name = :'asset_project_path';
select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects where bucket_id = 'organization-brand-assets' and name = :'asset_logo_project_path';

-- A regular member cannot upload to the private organization bucket.
do $asset_storage_insert$
begin
  begin
    insert into storage.objects (bucket_id, name)
    values (
      'organization-brand-assets',
      current_setting('pactora.test.asset_org') || '/forbidden.png'
    );
    raise exception 'A regular member unexpectedly uploaded a private brand asset';
  exception when insufficient_privilege then null;
  end;
end;
$asset_storage_insert$;

-- A regular member cannot add, rename, reclassify or remove brand assets.
do $asset_test$
begin
  begin
    insert into public.organization_document_assets (
      organization_id, display_name, category, storage_path, mime_type, size_bytes, created_by
    ) values (
      current_setting('pactora.test.asset_org')::uuid, 'Forbidden', 'logo',
      current_setting('pactora.test.asset_org') || '/forbidden.png', 'image/png', 10, auth.uid()
    );
    raise exception 'A regular member unexpectedly inserted a brand asset';
  exception when insufficient_privilege then null;
  end;
end;
$asset_test$;

update public.organization_document_assets
set display_name = 'Member rename'
where id = :'asset_test_id';
select 1 / case when count(*) = 1 and min(display_name) = 'PACTORA Logo' then 1 else 0 end
from public.organization_document_assets where id = :'asset_test_id';

delete from public.organization_document_assets where id = :'asset_test_id';
select 1 / case when count(*) = 1 then 1 else 0 end
from public.organization_document_assets where id = :'asset_test_id';

-- Outsiders cannot enumerate either metadata or private storage objects.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.organization_document_assets where id in (:'asset_test_id', :'asset_project_id', :'asset_background_id', :'asset_logo_project_id');
select 1 / case when count(*) = 0 then 1 else 0 end
from storage.objects where bucket_id = 'organization-brand-assets' and name in (:'asset_test_path', :'asset_project_path', :'asset_background_path', :'asset_logo_project_path');

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
update public.organization_document_assets set display_name = 'Renamed by owner' where id = :'asset_test_id';
select 1 / case when count(*) = 1 and min(display_name) = 'Renamed by owner' then 1 else 0 end
from public.organization_document_assets where id = :'asset_test_id';

do $asset_path_scope$
begin
  begin
    insert into public.organization_document_assets (
      organization_id, display_name, category, storage_path, mime_type, size_bytes, created_by
    ) values (
      current_setting('pactora.test.asset_org')::uuid, 'Forged path', 'logo',
      current_setting('pactora.test.asset_org') || '/../other-org/forged.png', 'image/png', 10, auth.uid()
    );
    raise exception 'An asset with a cross-organization storage path was accepted';
  exception when check_violation then null;
  end;
end;
$asset_path_scope$;

do $asset_immutable$
begin
  begin
    update public.organization_document_assets
    set storage_path = 'another-organization/forged.png'
    where id = current_setting('pactora.test.asset_id')::uuid;
    raise exception 'An organization manager unexpectedly changed an immutable storage path';
  exception when insufficient_privilege then null;
  end;
end;
$asset_immutable$;
delete from public.organization_document_assets where id in (:'asset_test_id', :'asset_project_id', :'asset_background_id');
select 1 / case when count(*) = 0 then 1 else 0 end
from public.organization_document_assets where id in (:'asset_test_id', :'asset_project_id', :'asset_background_id');

reset role;
delete from storage.objects where bucket_id = 'organization-brand-assets' and name in (:'asset_test_path', :'asset_project_path', :'asset_background_path');

\echo "Organization document asset isolation assertions passed."
