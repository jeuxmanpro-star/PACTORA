import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type OrganizationTask = {
  id: string;
  title: string;
  description: string | null;
  priority: "low" | "normal" | "high";
  status: "open" | "in_progress" | "completed" | "cancelled";
  due_at: string | null;
  created_at: string;
};

const priorityLabels = { low: "Basse", normal: "Normale", high: "Haute" };
const statusLabels = { open: "À faire", in_progress: "En cours", completed: "Terminée", cancelled: "Annulée" };

export default async function OrganizationTasksPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: membership }, { data: organization }] = await Promise.all([
    supabase.from("organization_memberships").select("role,status")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
  ]);
  if (membership?.status !== "active" || !organization) notFound();

  const { data: tasks, error } = await supabase.from("organization_tasks")
    .select("id,title,description,priority,status,due_at,created_at")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false }).limit(100) as unknown as {
      data: OrganizationTask[] | null; error: { message: string } | null;
    };

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="tasks"
    canViewAudit={["owner","admin"].includes(membership.role)}
    canManageTeam={["owner","admin"].includes(membership.role)}
    canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content">
      <WorkspaceModuleRail organizationId={organizationId} active="tasks" showOperations={["owner","admin"].includes(membership.role)} />
      <section className="workspace-intro">
        <p className="eyebrow">ORGANISATION / OPÉRATIONS</p>
        <h1>Tâches</h1>
        <p>Retrouvez les tâches créées par vos automatisations et suivez leur état.</p>
      </section>
      {error ? <section className="workspace-section"><p className="auth-error">Impossible de charger les tâches. Vérifiez que la migration des tâches est appliquée.</p></section>
        : tasks?.length ? <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">SUIVI OPÉRATIONNEL</p><h2>Les dernières tâches</h2></div><span>{tasks.length} affichée(s)</span></div>
          <div className="space-y-3">{tasks.map(task => <article className="file-card space-y-2 p-4" key={task.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{task.title}</strong>
              <span className="document-status">{statusLabels[task.status]}</span>
            </div>
            {task.description ? <p className="text-sm text-[var(--muted)]">{task.description}</p> : null}
            <div className="flex flex-wrap gap-3 text-xs text-[var(--muted)]">
              <span>Priorité : {priorityLabels[task.priority]}</span>
              <span>{task.due_at ? "Échéance : " + new Date(task.due_at).toLocaleString("fr-FR") : "Sans échéance"}</span>
              <span>Créée le {new Date(task.created_at).toLocaleString("fr-FR")}</span>
            </div>
          </article>)}</div>
        </section> : <section className="workspace-empty">
          <h3>Aucune tâche pour le moment.</h3>
          <p>Ajoutez une action « Créer une tâche » à un scénario d’automatisation pour générer des tâches dans cet espace.</p>
        </section>}
    </main>
  </WorkspaceShell>;
}
