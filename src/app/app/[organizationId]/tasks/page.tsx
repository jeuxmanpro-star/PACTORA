import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createWorkspaceTaskAction, updateWorkspaceTaskStatusAction, reassignWorkspaceTaskAction } from "../task-actions";
import styles from "./tasks.module.css";

export const dynamic = "force-dynamic";

type TaskStatus = "open" | "in_progress" | "blocked" | "completed" | "cancelled";
type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: "low" | "normal" | "high" | "urgent";
  created_by: string;
  assignee_user_id: string;
  due_date: string | null;
  timezone: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

const statusLabels: Record<TaskStatus, string> = {
  open: "À faire",
  in_progress: "En cours",
  blocked: "Bloquée",
  completed: "Terminée",
  cancelled: "Annulée",
};
const priorityLabels = { low: "Basse", normal: "Normale", high: "Haute", urgent: "Urgente" } as const;
const resultMessages: Record<string, string> = {
  created: "Tâche créée.",
  updated: "Statut de la tâche mis à jour.",
  assigned: "Tâche réattribuée.",
  invalid: "Vérifiez les champs et l’appartenance des collaborateurs.",
  forbidden: "Votre rôle ne permet pas cette opération.",
  transition: "Cette transition de statut n’est pas autorisée.",
  failed: "L’opération n’a pas abouti. Réessayez.",
  unavailable: "Le service est momentanément indisponible.",
};

export default async function TasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const [{ organizationId }, query] = await Promise.all([params, searchParams]);
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") notFound();

  const [{ data: organization, error: organizationError }, { data: members, error: membersError }, { data: taskRows, error: tasksError }] = await Promise.all([
    supabase.from("organizations").select("id,name,timezone").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("user_id,role,status")
      .eq("organization_id", organizationId).eq("status", "active"),
    supabase.from("workspace_tasks")
      .select("id,title,description,status,priority,created_by,assignee_user_id,due_date,timezone,created_at,updated_at,completed_at")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(200) as unknown as Promise<{ data: TaskRow[] | null; error: { message: string } | null }>,
  ]);
  if (organizationError || !organization) notFound();

  const userIds = [...new Set((members ?? []).map((member) => member.user_id))];
  const { data: profiles } = userIds.length
    ? await supabase.from("profiles").select("user_id,display_name").in("user_id", userIds)
    : { data: [] as { user_id: string; display_name: string | null }[] };
  const names = new Map((profiles ?? []).map((profile) => [profile.user_id, profile.display_name || "Collaborateur"]));
  const team = (members ?? []).map((member) => ({
    userId: member.user_id,
    name: names.get(member.user_id) ?? "Collaborateur",
    role: member.role,
  }));
  const tasks = taskRows ?? [];
  const canManage = ["owner", "admin", "manager"].includes(membership.role);
  const personalTasks = tasks.filter((task) => task.assignee_user_id === auth.user.id);
  const openCount = tasks.filter((task) => !["completed", "cancelled"].includes(task.status)).length;
  const overdueCount = tasks.filter((task) =>
    task.due_date && task.due_date < new Intl.DateTimeFormat("en-CA", { timeZone: organization.timezone }).format(new Date())
    && !["completed", "cancelled"].includes(task.status)
  ).length;

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="tasks"
      canViewAudit={["owner", "admin"].includes(membership.role)}
      canManageTeam={["owner", "admin"].includes(membership.role)}
      canManageFinance={canManage}>
      <main className={styles.page}>
        <header className={styles.intro}>
          <div>
            <p className={styles.eyebrow}>ORGANISATION / EXÉCUTION</p>
            <h1>Centre des tâches</h1>
            <p>Transformez les actions à réaliser en responsabilités claires, avec un suivi et un historique fiables.</p>
          </div>
          <div className={styles.stats}>
            <div><strong>{openCount}</strong><span>À traiter</span></div>
            <div><strong>{personalTasks.length}</strong><span>Pour moi</span></div>
            <div><strong>{overdueCount}</strong><span>En retard</span></div>
          </div>
        </header>

        {query.result && resultMessages[query.result] ? (
          <p className={query.result === "created" || query.result === "updated" || query.result === "assigned" ? styles.success : styles.error}
            role="status">{resultMessages[query.result]}</p>
        ) : null}

        <section className={styles.createPanel}>
          <div className={styles.sectionHeading}>
            <div><span className={styles.eyebrow}>NOUVELLE ACTION</span><h2>Créer une tâche</h2></div>
            <span className={styles.hint}>Les tâches sont distinctes des notifications.</span>
          </div>
          <form action={createWorkspaceTaskAction} className={styles.form}>
            <input type="hidden" name="organizationId" value={organizationId} />
            <input type="hidden" name="timezone" value={organization.timezone || "Africa/Ouagadougou"} />
            <label className={styles.full}>Intitulé
              <input name="title" required minLength={2} maxLength={160} placeholder="Ex. Valider le devis du client" />
            </label>
            <label className={styles.full}>Description
              <textarea name="description" maxLength={4000} rows={3} placeholder="Précisez le résultat attendu, les étapes ou les informations utiles." />
            </label>
            <label>Responsable
              <select name="assigneeUserId" defaultValue={canManage ? auth.user.id : auth.user.id}>
                {team.map((member) => (
                  <option key={member.userId} value={member.userId} disabled={!canManage && member.userId !== auth.user.id}>
                    {member.name}{member.userId === auth.user.id ? " (moi)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>Priorité
              <select name="priority" defaultValue="normal">
                <option value="low">Basse</option><option value="normal">Normale</option>
                <option value="high">Haute</option><option value="urgent">Urgente</option>
              </select>
            </label>
            <label>Échéance
              <input type="date" name="dueDate" />
            </label>
            <div className={styles.submitCell}><button type="submit">Créer la tâche <span aria-hidden="true">↗</span></button></div>
          </form>
        </section>

        <section className={styles.listSection}>
          <div className={styles.sectionHeading}>
            <div><span className={styles.eyebrow}>SUIVI OPÉRATIONNEL</span><h2>Tâches de l’organisation</h2></div>
            <span className={styles.hint}>{tasks.length} tâche(s) récentes · 200 maximum</span>
          </div>
          {tasksError || membersError ? <p className={styles.error}>Les tâches ou les membres n’ont pas pu être chargés. Vérifiez les migrations et les droits d’accès.</p> : null}
          {!tasks.length && !tasksError ? <div className={styles.empty}><strong>Votre espace est prêt.</strong><p>Créez la première tâche ou attribuez une action à un collaborateur.</p></div> : null}
          <div className={styles.taskList}>
            {tasks.map((task) => {
              const assignee = names.get(task.assignee_user_id) ?? "Collaborateur";
              const isClosed = task.status === "completed" || task.status === "cancelled";
              const isOverdue = Boolean(task.due_date && task.due_date < new Intl.DateTimeFormat("en-CA", { timeZone: task.timezone }).format(new Date()) && !isClosed);
              return (
                <article className={styles.taskCard} id={`task-${task.id}`} key={task.id}>
                  <div className={styles.taskMain}>
                    <div className={styles.taskTitleLine}>
                      <h3>{task.title}</h3>
                      <span className={styles[`priority_${task.priority}`]}>{priorityLabels[task.priority]}</span>
                    </div>
                    {task.description ? <p>{task.description}</p> : null}
                    <div className={styles.meta}>
                      <span>{assignee === (names.get(auth.user.id) ?? "Collaborateur") ? "Moi" : assignee}</span>
                      {task.due_date ? <span className={isOverdue ? styles.overdue : ""}>{isOverdue ? "En retard · " : "Échéance · "}{new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: task.timezone }).format(new Date(`${task.due_date}T12:00:00Z`))}</span> : <span>Sans échéance</span>}
                      <span>Créée le {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(task.created_at))}</span>
                    </div>
                  </div>
                  <div className={styles.taskControls}>
                    <span className={styles[`status_${task.status}`]}>{statusLabels[task.status]}</span>
                    {!isClosed ? (
                      <form action={updateWorkspaceTaskStatusAction}>
                        <input type="hidden" name="organizationId" value={organizationId} />
                        <input type="hidden" name="taskId" value={task.id} />
                        <select name="status" defaultValue={task.status} aria-label={`Statut de ${task.title}`}>
                          <option value="open">À faire</option><option value="in_progress">En cours</option>
                          <option value="blocked">Bloquée</option><option value="completed">Terminée</option>
                          <option value="cancelled">Annulée</option>
                        </select>
                        <button type="submit">Mettre à jour</button>
                      </form>
                    ) : task.status === "completed" && canManage ? (
                      <form action={updateWorkspaceTaskStatusAction}>
                        <input type="hidden" name="organizationId" value={organizationId} />
                        <input type="hidden" name="taskId" value={task.id} />
                        <input type="hidden" name="status" value="open" />
                        <button type="submit">Rouvrir</button>
                      </form>
                    ) : null}
                    {canManage && !isClosed && team.length > 1 ? (
                      <form action={reassignWorkspaceTaskAction}>
                        <input type="hidden" name="organizationId" value={organizationId} />
                        <input type="hidden" name="taskId" value={task.id} />
                        <select name="assigneeUserId" defaultValue={task.assignee_user_id} aria-label={`Réattribuer ${task.title}`}>
                          {team.map((member) => <option key={member.userId} value={member.userId}>{member.name}</option>)}
                        </select>
                        <button type="submit">Réattribuer</button>
                      </form>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>
    </WorkspaceShell>
  );
}
