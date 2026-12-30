-- Consolidate the personal-profile and organization-colleague read rules.
-- Permissive policies for the same role/command are ORed; this keeps the same
-- authorization union while removing a redundant policy evaluation.
alter policy profiles_select_self
on public.profiles
using (
  (user_id = (select auth.uid()))
  or exists (
    select 1
    from public.organization_memberships colleague
    where colleague.user_id = profiles.user_id
      and colleague.status = 'active'
      and public.is_org_member(colleague.organization_id)
  )
);

drop policy profiles_select_org_colleagues
on public.profiles;
