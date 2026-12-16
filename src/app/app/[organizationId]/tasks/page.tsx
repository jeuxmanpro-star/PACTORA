import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TaskCreateForm, TaskReassignForm, TaskStatusForm } from "./task-forms";
import styles from "./tasks.module.css";

export const dynamic = "force-dynamic";

type Member = { user_id: string; display_name: string | null; role: string };
type Task = {
  id: string; title: string; description: string | null; status: string; priority: string;
  creator_id: string; assignee_id: string; due_at: string | null; timezone: string;
  created_at: string; completed_at: string | null; cancelled_at: string | null;
};

const statusLabels: Record<string,string> = {
  open:"À faire", in_progress:"En cours", blocked:"Bloquée", completed:"Terminée", cancelled:"Annulée",
};
const priorityLabels: Record<string,string> = {
  low:"Basse", normal:"Normale", high:"Haute", urgent:"Urgente",
};
const priorityOrder: Record<string,number> = { urgent:0, high:1, normal:2, low:3 };

function formatDue(value: string, timezone: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date invalide";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle:"medium", timeStyle:"short", timeZone:timezone,
  }).format(date);
}

export default async function TasksPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id",organizationId)
    .eq("user_id",auth.user.id).maybeSingle();
  if (membership?.status !== "active") notFound();
  const canManage = ["owner","admin","manager"].includes(membership.role);

  const [{data:organization,error:organizationError},{data:members,error:membersError},{data:tasks,error:tasksError}] = await Promise.all([
    supabase.from("organizations").select("id,name,timezone").eq("id",organizationId).maybeSingle(),
    supabase.from("organization_memberships")
      .select("user_id,role,profiles(display_name)")
      .eq("organization_id",organizationId).eq("status","active")
      .order("role").order("joined_at") as unknown as Promise<{data:Array<{user_id:string;role:string;profiles:{display_name:string|null}|{display_name:string|null}[]|null}>|null;error:{message:string}|null}>,
    supabase.from("organization_tasks")
      .select("id,title,description,status,priority,creator_id,assignee_id,due_at,timezone,created_at,completed_at,cancelled_at")
      .eq("organization_id",organizationId)
      .order("created_at",{ascending:false}).limit(200) as unknown as Promise<{data:Task[]|null;error:{message:string}|null}>,
  ]);
  if (organizationError || !organization) notFound();

  const activeMembers: Member[] = (members ?? []).map(member => {
    const profile = Array.isArray(member.profiles) ? member.profiles[0] : member.profiles;
    return {user_id:member.user_id,role:member.role,display_name:profile?.display_name ?? null};
  });
  const memberNames = new Map(activeMembers.map(member=>[member.user_id,member.display_name || "Membre de l’équipe"]));
  const rows = [...(tasks ?? [])].sort((a,b)=>{
    const terminalA = ["completed","cancelled"].includes(a.status) ? 1 : 0;
    const terminalB = ["completed","cancelled"].includes(b.status) ? 1 : 0;
    if (terminalA !== terminalB) return terminalA-terminalB;
    const priorityDelta = (priorityOrder[a.priority] ?? 9) - (priorityOrder[b.priority] ?? 9);
    if (priorityDelta !== 0) return priorityDelta;
    if (!a.due_at) return b.due_at ? 1 : 0;
    if (!b.due_at) return -1;
    return new Date(a.due_at).getTime()-new Date(b.due_at).getTime();
  });
  const openCount = rows.filter(task=>["open","in_progress","blocked"].includes(task.status)).length;
  const overdueCount = rows.filter(task=>task.due_at && new Date(task.due_at).getTime()<Date.now() && !["completed","cancelled"].includes(task.status)).length;
  const completedCount = rows.filter(task=>task.status==="completed").length;

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="tasks"
    canViewAudit={["owner","admin"].includes(membership.role)}
    canManageTeam={["owner","admin"].includes(membership.role)}
    canManageFinance={canManage}>
    <main className={"workspace-content "+styles.page}>
      <section className="workspace-intro">
        <p className="eyebrow">ORGANISATION / PILOTAGE OPÉRATIONNEL</p>
        <h1>Tâches & responsabilités.</h1>
        <p>Attribuez clairement le travail, suivez les échéances et conservez l’historique des décisions.</p>
      </section>

      <section className={styles.metrics} aria-label="Indicateurs des tâches">
        <article><span>À traiter</span><strong>{openCount}</strong><small>Tâches non terminées</small></article>
        <article className={overdueCount?styles.warning:""}><span>En retard</span><strong>{overdueCount}</strong><small>Échéance dépassée</small></article>
        <article><span>Terminées</span><strong>{completedCount}</strong><small>Historique conservé</small></article>
        <article><span>Équipe active</span><strong>{activeMembers.length}</strong><small>Membres attribuables</small></article>
      </section>

      {canManage ? <section className={"workspace-section "+styles.createSection}>
        <div className="workspace-section-heading"><div><p className="eyebrow">NOUVELLE ACTION</p><h2>Créer une tâche</h2></div><span>Attribution à un membre actif</span></div>
        {membersError?<p className="auth-error">Impossible de charger les membres de l’organisation.</p>:
          <TaskCreateForm organizationId={organizationId} timezone={organization.timezone || "UTC"} members={activeMembers}/>}
      </section> : <section className={"workspace-section "+styles.memberNotice}>
        <p>Vous pouvez faire avancer les tâches qui vous sont attribuées. La création et la réattribution sont réservées aux responsables.</p>
      </section>}

      <section className={"workspace-section "+styles.listSection}>
        <div className="workspace-section-heading"><div><p className="eyebrow">SUIVI DE L’ÉQUIPE</p><h2>Registre des tâches</h2></div><span>{rows.length} affichée(s)</span></div>
        {tasksError?<p className="auth-error">Le registre des tâches n’a pas pu être chargé.</p>:null}
        {!rows.length&&!tasksError?<div className="workspace-empty"><p>Aucune tâche dans cet espace. Les tâches qui vous seront attribuées apparaîtront ici.</p></div>:null}
        <div className={styles.list}>
          {rows.map(task=>{
            const overdue=task.due_at && new Date(task.due_at).getTime()<Date.now() && !["completed","cancelled"].includes(task.status);
            return <article className={styles.taskCard} key={task.id}>
              <div className={styles.taskMain}>
                <div className={styles.taskBadges}>
                  <span className={styles["priority_"+task.priority]}>{priorityLabels[task.priority]??task.priority}</span>
                  <span className={styles["status_"+task.status]}>{statusLabels[task.status]??task.status}</span>
                  {overdue?<span className={styles.overdue}>En retard</span>:null}
                </div>
                <h3>{task.title}</h3>
                {task.description?<p>{task.description}</p>:null}
                <div className={styles.meta}>
                  <span>Responsable : <strong>{memberNames.get(task.assignee_id)??"Membre inactif"}</strong></span>
                  <span>Créée le {new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeZone:organization.timezone||"UTC"}).format(new Date(task.created_at))}</span>
                  {task.due_at?<span className={overdue?styles.dueOverdue:""}>Échéance : {formatDue(task.due_at,task.timezone)}</span>:<span>Sans échéance</span>}
                </div>
              </div>
              <div className={styles.taskActions}>
                <TaskStatusForm organizationId={organizationId} taskId={task.id} status={task.status} canReopen={canManage}/>
                {canManage&&task.status!=="cancelled"?<TaskReassignForm organizationId={organizationId} taskId={task.id} assigneeId={task.assignee_id} members={activeMembers}/>:null}
              </div>
            </article>;
          })}
        </div>
        {rows.length===200?<p className={styles.limit}>Les 200 tâches les plus récentes sont affichées. L’historique complet reste conservé.</p>:null}
      </section>
    </main>
  </WorkspaceShell>;
}
