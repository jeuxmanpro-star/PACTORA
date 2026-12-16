import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AutomationRuleEditor } from "../rule-editor";
import styles from "../rule-editor.module.css";

export const dynamic = "force-dynamic";
type Member = { user_id: string; role: string; display_name: string | null };

export default async function NewAutomationPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();

  const [{ data: organization }, { data: memberships }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("user_id,role").eq("organization_id", organizationId).eq("status", "active"),
  ]);
  if (!organization) notFound();
  const userIds = (memberships ?? []).map((member) => member.user_id);
  const { data: profiles } = userIds.length
    ? await supabase.from("profiles").select("user_id,display_name").in("user_id", userIds)
    : { data: [] as { user_id: string; display_name: string | null }[] };
  const profileNames = new Map((profiles ?? []).map((profile) => [profile.user_id, profile.display_name]));
  const members: Member[] = (memberships ?? []).map((member) => ({
    user_id: member.user_id, role: member.role, display_name: profileNames.get(member.user_id) ?? null,
  }));

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="automations"
      canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={true}>
      <main className={"workspace-content " + styles.page}>
        <section className="workspace-intro">
          <p className="eyebrow">AUTOMATISATIONS / CONSTRUCTEUR</p>
          <h1>Nouvelle règle.</h1>
          <p>Assemblez un déclencheur, jusqu’à 20 conditions et jusqu’à 10 actions ordonnées, avec les membres actifs de l’organisation.</p>
        </section>
        <AutomationRuleEditor organizationId={organizationId} members={members} />
      </main>
    </WorkspaceShell>
  );
}
