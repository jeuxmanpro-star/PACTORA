import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TaskManager } from "./task-manager";

export const dynamic = "force-dynamic";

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

  const canEdit = membership.role !== "viewer";
  const [{ data: tasks, error: taskError }, { data: memberships }] = await Promise.all([
    supabase.from("organization_tasks")
      .select("id,title,description,priority,status,due_at,created_at,updated_at,completed_at,created_by,assigned_to,source_workflow_id,parent_task_id")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(200),
    supabase.from("organization_memberships").select("user_id,role")
      .eq("organization_id", organizationId).eq("status", "active").neq("role", "viewer"),
  ]);
  const userIds = [...new Set((memberships ?? []).map((item) => item.user_id))];
  const { data: profiles } = userIds.length
    ? await supabase.from("profiles").select("user_id,display_name").in("user_id", userIds)
    : { data: [] as { user_id: string; display_name: string | null }[] };
  const names = new Map((profiles ?? []).map((profile) => [profile.user_id, profile.display_name]));
  const members = (memberships ?? []).map((member) => ({
    userId: member.user_id, role: member.role, name: names.get(member.user_id) || "Membre de l’organisation",
  }));

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="tasks"
    canViewAudit={["owner","admin"].includes(membership.role)}
    canManageTeam={["owner","admin"].includes(membership.role)}
    canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content">
      <WorkspaceModuleRail organizationId={organizationId} active="tasks" showOperations={["owner","admin"].includes(membership.role)} />
      <section className="workspace-intro">
        <p className="eyebrow">{organization.name} / OPÉRATIONS</p>
        <h1>Tâches</h1>
        <p>Organisez le travail de l’équipe, attribuez les responsabilités et suivez chaque échéance.</p>
      </section>
      {taskError
        ? <section className="workspace-section"><p className="auth-error">Impossible de charger les tâches. Vérifiez la migration du module Tâches.</p></section>
        : <TaskManager organizationId={organizationId} initialTasks={tasks ?? []} members={members} canEdit={canEdit} />}
    </main>
  </WorkspaceShell>;
}
