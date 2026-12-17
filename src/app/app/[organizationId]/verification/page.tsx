import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { InstitutionalVerificationForm } from "../institutional-verification-form";

export const dynamic = "force-dynamic";

export default async function InstitutionalVerificationPage({
  params,
}: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner","admin"].includes(membership.role)) notFound();

  const [{ data: organization }, { data: profile, error }, { data: reviewEvents }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_verification_profiles").select(
      "legal_name,entity_type,registration_country,registration_number,tax_identifier,registered_address,contact_email,contact_phone,website_url,verification_status"
    ).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("organization_verification_events")
      .select("id,event_type,status_before,status_after,created_at")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  if (!organization) notFound();

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name}
      active="verification" canManageTeam={["owner","admin"].includes(membership.role)}
      canViewAudit={["owner","admin"].includes(membership.role)} canManageFinance>
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA / INSTITUTIONAL TRUST</p>
          <h1>Identité institutionnelle.</h1>
          <p>Centralisez l’identité légale de votre organisation et préparez les contrôles de confiance.</p>
        </section>
        {error ? <div className="workspace-empty"><h3>Le module n’est pas encore disponible.</h3><p>Vérifiez que la migration d’identité institutionnelle est appliquée.</p></div> :
          <InstitutionalVerificationForm organizationId={organizationId} profile={profile ?? null}
            reviewEvents={reviewEvents ?? []}
            canEdit={["owner","admin"].includes(membership.role)}/>
        }
      </main>
    </WorkspaceShell>
  );
}
