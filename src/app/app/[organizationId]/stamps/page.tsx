import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { StampStudio } from "./stamp-studio";

export const dynamic = "force-dynamic";

export default async function StampsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();

  const { data: organization, error } = await supabase.from("organizations")
    .select("id,name").eq("id", organizationId).maybeSingle();
  if (error || !organization) notFound();

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="stamps" canManageFinance>
    <main className="workspace-content stamp-studio-page">
      <section className="workspace-intro">
        <p className="eyebrow">IDENTITÉ DOCUMENTAIRE / ATELIER DE CRÉATION</p>
        <h1>Stamp Studio</h1>
        <p>Créez un cachet visuel cohérent avec votre organisation, puis exportez-le pour vos documents.</p>
      </section>
      <StampStudio organizationName={organization.name} />
    </main>
  </WorkspaceShell>;
}
