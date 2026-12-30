create or replace function public.read_organization_pispi_credentials(target_organization_id uuid)
returns table (
  credentials_ciphertext text,
  encryption_iv text,
  encryption_tag text,
  encryption_version integer
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select c.credentials_ciphertext, c.encryption_iv, c.encryption_tag, c.encryption_version
  from public.organization_bank_connections c
  where c.organization_id = target_organization_id
    and c.provider = 'pi_spi'
    and exists (
      select 1
      from public.organization_memberships m
      where m.organization_id = target_organization_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
        and m.role in ('owner', 'admin')
    );
$$;

revoke all on function public.read_organization_pispi_credentials(uuid) from public, anon, authenticated;
grant execute on function public.read_organization_pispi_credentials(uuid) to authenticated;

comment on function public.read_organization_pispi_credentials(uuid) is
  'Returns only AES-256-GCM ciphertext for an active organization owner/admin. The plaintext key exists only in the server runtime.';
