-- Keep profile visibility semantics while combining the two permissive SELECT paths.
-- The self lookup is evaluated once per statement instead of once per candidate row.
drop policy if exists profiles_select_self on public.profiles;
drop policy if exists profiles_select_org_colleagues on public.profiles;

create policy profiles_select_self_or_org_colleagues
on public.profiles
for select
to authenticated
using (
  user_id = (select auth.uid())
  or exists (
    select 1
    from public.organization_memberships colleague
    where colleague.user_id = profiles.user_id
      and colleague.status = 'active'
      and public.is_org_member(colleague.organization_id)
  )
);
