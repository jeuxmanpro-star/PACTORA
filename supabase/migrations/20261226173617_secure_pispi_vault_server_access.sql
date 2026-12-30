create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

do $$
declare
  installed_schema text;
begin
  select n.nspname into installed_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';

  if installed_schema is distinct from 'extensions' then
    execute 'alter extension pgcrypto set schema extensions';
  end if;
end;
$$;

grant usage on schema extensions to authenticated;
grant execute on function extensions.digest(bytea, text) to authenticated;

drop policy if exists organization_bank_connections_manager_read on public.organization_bank_connections;
drop policy if exists organization_bank_connections_manager_insert on public.organization_bank_connections;
drop policy if exists organization_bank_connections_manager_update on public.organization_bank_connections;
drop policy if exists organization_bank_connections_manager_delete on public.organization_bank_connections;

grant select (credentials_ciphertext, encryption_iv, encryption_tag, encryption_version)
  on table public.organization_bank_connections to authenticated;

create policy organization_bank_connections_manager_read
  on public.organization_bank_connections for select to authenticated
  using (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_bank_connections.organization_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
        and m.role in ('owner', 'admin')
    )
    and extensions.digest(
      convert_to(coalesce((coalesce(current_setting('request.headers', true), '{}')::jsonb)->>'x-pactora-server-proof', ''), 'UTF8'),
      'sha256'
    ) = decode('f41b896990ae53b38e1f86995638f6b1d5cfe6a7e85df2a7dc2c11f5adcca65b', 'hex')
  );

create policy organization_bank_connections_manager_insert
  on public.organization_bank_connections for insert to authenticated
  with check (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_bank_connections.organization_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
        and m.role in ('owner', 'admin')
    )
    and extensions.digest(
      convert_to(coalesce((coalesce(current_setting('request.headers', true), '{}')::jsonb)->>'x-pactora-server-proof', ''), 'UTF8'),
      'sha256'
    ) = decode('f41b896990ae53b38e1f86995638f6b1d5cfe6a7e85df2a7dc2c11f5adcca65b', 'hex')
  );

create policy organization_bank_connections_manager_update
  on public.organization_bank_connections for update to authenticated
  using (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_bank_connections.organization_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
        and m.role in ('owner', 'admin')
    )
    and extensions.digest(
      convert_to(coalesce((coalesce(current_setting('request.headers', true), '{}')::jsonb)->>'x-pactora-server-proof', ''), 'UTF8'),
      'sha256'
    ) = decode('f41b896990ae53b38e1f86995638f6b1d5cfe6a7e85df2a7dc2c11f5adcca65b', 'hex')
  )
  with check (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_bank_connections.organization_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
        and m.role in ('owner', 'admin')
    )
    and extensions.digest(
      convert_to(coalesce((coalesce(current_setting('request.headers', true), '{}')::jsonb)->>'x-pactora-server-proof', ''), 'UTF8'),
      'sha256'
    ) = decode('f41b896990ae53b38e1f86995638f6b1d5cfe6a7e85df2a7dc2c11f5adcca65b', 'hex')
  );

create policy organization_bank_connections_manager_delete
  on public.organization_bank_connections for delete to authenticated
  using (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_bank_connections.organization_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
        and m.role in ('owner', 'admin')
    )
    and extensions.digest(
      convert_to(coalesce((coalesce(current_setting('request.headers', true), '{}')::jsonb)->>'x-pactora-server-proof', ''), 'UTF8'),
      'sha256'
    ) = decode('f41b896990ae53b38e1f86995638f6b1d5cfe6a7e85df2a7dc2c11f5adcca65b', 'hex')
  );

revoke all on function public.read_organization_pispi_credentials(uuid) from public, anon, authenticated;
drop function if exists public.read_organization_pispi_credentials(uuid);

comment on table public.organization_bank_connections is
  'Server-only organization bank credentials. RLS requires a private server proof header; credential material is AES-256-GCM encrypted.';
