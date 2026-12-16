import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { OrganizationTeamPanel } from "../organization-team-panel";

export const dynamic = "force-dynamic";

export default async function OrganizationTeamPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect("/auth/sign-in");
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role, status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) notFound();

  const [{ data: organization }, { data: memberships, error: memberError }, { data: invitations, error: invitationError }] = await Promise.all([
    supabase.from("organizations").select("id, name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships")
      .select("user_id, role, status, joined_at")
      .eq("organization_id", organizationId)
      .order("joined_at", { ascending: true }),
    supabase.from("organization_invitations")
      .select("id, invited_email, invited_role, status, created_at, expires_at")
      .eq("organization_id", organizationId)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }),
  ]);
  if (!organization) notFound();

  const userIds = (memberships ?? []).map((item) => item.user_id);
  const { data: profiles } = userIds.length
    ? await supabase.from("profiles").select("user_id, display_name").in("user_id", userIds)
    : { data: [] as { user_id: string; display_name: string | null }[] };
  const profileNames = new Map((profiles ?? []).map((profile) => [profile.user_id, profile.display_name]));
  const members = (memberships ?? []).map((item) => ({
    ...item,
    display_name: profileNames.get(item.user_id) ?? null,
  }));

  return (
    <WorkspaceShell
      organizationId={organizationId}
      organizationName={organization.name}
      active="team"
      canManageTeam
      canViewAudit
      canManageFinance
    >
      <main className="workspace-content team-page">
        <section className="workspace-intro">
          <p className="eyebrow">{organization.name} / GOUVERNANCE</p>
          <h1>Votre équipe.</h1>
          <p>Invitez des collaborateurs et contrôlez précisément leur niveau d’accès à cet espace.</p>
        </section>
        {memberError || invitationError ? (
          <div className="workspace-empty">
            <h3>La gestion d’équipe n’est pas encore disponible.</h3>
            <p>Vérifiez que la migration de collaboration PACTORA a été appliquée à Supabase et que les politiques d’accès sont actives.</p>
          </div>
        ) : (
          <OrganizationTeamPanel
            organizationId={organizationId}
            members={members}
            invitations={invitations ?? []}
          />
        )}
      </main>
    </WorkspaceShell>
  );
}
