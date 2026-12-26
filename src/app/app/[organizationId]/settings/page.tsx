import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { OrganizationSettingsForm } from "../organization-settings-form";
import { PispiConnectionPanel } from "../pi-spi-connection-panel";

export const dynamic = "force-dynamic";

export default async function OrganizationSettingsPage({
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
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) notFound();

  const { data: organization, error } = await supabase
    .from("organizations")
    .select("id,name,legal_name,contact_email,contact_phone,address_line1,address_line2,city,region,postal_code,country_code,currency_code,timezone,locale")
    .eq("id", organizationId)
    .maybeSingle();

  if (error || !organization) notFound();

  return (
    <WorkspaceShell
      organizationId={organizationId}
      organizationName={organization.name}
      active="settings"
      canManageTeam
      canViewAudit
      canManageFinance
    >
      <main className="workspace-content organization-settings-page">
        <section className="workspace-intro">
          <p className="eyebrow">ORGANISATION / CONFIGURATION</p>
          <h1>Paramètres de l’espace.</h1>
          <p>Identité, coordonnées et préférences régionales de votre organisation.</p>
        </section>
        <section className="workspace-section">
          <OrganizationSettingsForm
            organizationId={organizationId}
            initial={organization}
          />
        </section>
        <section className="workspace-section">
          <PispiConnectionPanel organizationId={organizationId} />
        </section>
      </main>
    </WorkspaceShell>
  );
}
