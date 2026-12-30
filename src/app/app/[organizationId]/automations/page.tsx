import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateWorkflowForm } from "./create-workflow-form";

export const dynamic = "force-dynamic";

export default async function AutomationsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }, { data: workflows, error }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organization_workflows").select("id,name,updated_at").eq("organization_id", organizationId).order("updated_at", { ascending: false }).limit(100),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  const canEdit = membership.role !== "viewer";
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="automations" canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content">
      <section className="workspace-intro"><p className="eyebrow">PACTORA / AUTOMATISATION</p><h1>Scénarios intelligents.</h1><p>Composez visuellement des déclencheurs, des actions et des conditions pour vos opérations.</p></section>
      {canEdit ? <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">NOUVEAU FLUX</p><h2>Créer une automatisation</h2></div></div><CreateWorkflowForm organizationId={organizationId} /></section> : <p className="team-governance-note">Votre rôle autorise la consultation des scénarios, mais pas leur création ou modification.</p>}
      <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">BIBLIOTHÈQUE</p><h2>Vos scénarios</h2></div><span>{workflows?.length ?? 0} scénario(s)</span></div>
        {error ? <p className="auth-error">Impossible de charger les scénarios. Vérifiez que la migration des automatisations est appliquée.</p> : workflows?.length ? <div className="file-list">{workflows.map((workflow) => <Link className="file-card" href={`/app/${organizationId}/automations/${workflow.id}`} key={workflow.id}><span className="file-icon">FLOW</span><div><h3>{workflow.name}</h3><p>Modifié le {new Date(workflow.updated_at).toLocaleDateString("fr-FR")}</p></div><span className="file-open">Ouvrir ↗</span></Link>)}</div> : <div className="workspace-empty"><h3>Aucun scénario enregistré.</h3><p>Créez un scénario pour commencer à automatiser les opérations de votre organisation.</p></div>}
      </section>
    </main>
  </WorkspaceShell>;
}
