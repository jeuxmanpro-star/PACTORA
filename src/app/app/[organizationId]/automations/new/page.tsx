import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AutomationRuleEditor } from "../rule-editor";
import styles from "../rule-editor.module.css";

export const dynamic = "force-dynamic";

export default async function NewAutomationPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();
  const { data: organization } = await supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle();
  if (!organization) notFound();

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="automations"
      canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={true}>
      <main className={"workspace-content " + styles.page}>
        <section className="workspace-intro">
          <p className="eyebrow">AUTOMATISATIONS / CONSTRUCTEUR</p>
          <h1>Nouvelle règle.</h1>
          <p>Définissez un événement, un filtre facultatif et une action contrôlée par les permissions de votre organisation.</p>
        </section>
        <AutomationRuleEditor organizationId={organizationId} />
      </main>
    </WorkspaceShell>
  );
}
