import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Shared organization context for the route layout and its page.
 * React cache deduplicates auth, membership and organization reads within one RSC render.
 */
export const getOrganizationContext = cache(async (organizationId: string) => {
  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();

  if (authError || !authData.user) {
    return {
      supabase,
      user: null,
      authError,
      membership: null,
      membershipError: null,
      organization: null,
      organizationError: null,
    };
  }

  const [{ data: membership, error: membershipError }, { data: organization, error: organizationError }] =
    await Promise.all([
      supabase.from("organization_memberships")
        .select("role, status")
        .eq("organization_id", organizationId)
        .eq("user_id", authData.user.id)
        .maybeSingle(),
      supabase.from("organizations")
        .select("id, name, slug, currency_code, timezone, locale")
        .eq("id", organizationId)
        .maybeSingle(),
    ]);

  return {
    supabase,
    user: authData.user,
    authError: null,
    membership,
    membershipError,
    organization,
    organizationError,
  };
});
