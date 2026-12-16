import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import styles from "./automations.module.css";

export const dynamic = "force-dynamic";

type Rule = { id: string; name: string; description: string | null; enabled: boolean; current_version_id: string | null; created_at: string };
type Execution = { id: string; rule_id: string; rule_version_id: string; event_id: string; state: string; created_at: string; started_at: string | null; finished_at: string | null; failure_code: string | null };
type Action = { id: string; execution_id: string; ordinal: number; action_type: string; state: string; failure_code: string | null };
type Event = { id: string; event_type: string };

const executionLabels: Record<string, string> = {
  queued: "En attente", evaluating: "Évaluation", awaiting_approval: "Approbation requise",
  running: "En cours", succeeded: "Réussie", partially_succeeded: "Partiellement réussie",
  failed: "Échec", cancelled: "Annulée", expired: "Expirée",
};
const actionLabels: Record<string, string> = {
  create_task: "Créer une tâche", in_app_notice: "Notification interne", request_approval: "Demander une approbation",
};
function formatDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date)
    : "Date indisponible";
}

export default async function AutomationsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();

  const [
    { data: organization },
    { data: rules, error: rulesError },
    { data: executions, error: executionsError },
    { count: pendingCount, error: pendingError },
    { count: failedCount, error: failedError },
    { count: succeededCount, error: succeededError },
  ] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("automation_rules").select("id,name,description,enabled,current_version_id,created_at")
      .eq("organization_id", organizationId).order("updated_at", { ascending: false }).limit(100).returns<Rule[]>(),
    supabase.from("automation_executions").select("id,rule_id,rule_version_id,event_id,state,created_at,started_at,finished_at,failure_code")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(25).returns<Execution[]>(),
    supabase.from("automation_approvals").select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId).eq("state", "pending"),
    supabase.from("automation_executions").select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId).eq("state", "failed"),
    supabase.from("automation_executions").select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId).eq("state", "succeeded"),
  ]);
  if (!organization) notFound();

  const executionRows = executions ?? [];
  const executionIds = executionRows.map((row) => row.id);
  const eventIds = [...new Set(executionRows.map((row) => row.event_id))];
  const [{ data: actions, error: actionsError }, { data: events }] = await Promise.all([
    executionIds.length
      ? supabase.from("automation_execution_actions").select("id,execution_id,ordinal,action_type,state,failure_code")
        .eq("organization_id", organizationId).in("execution_id", executionIds).order("ordinal").returns<Action[]>()
      : Promise.resolve({ data: [] as Action[], error: null }),
    eventIds.length
      ? supabase.from("automation_event_outbox").select("id,event_type").eq("organization_id", organizationId)
        .in("id", eventIds).returns<Event[]>()
      : Promise.resolve({ data: [] as Event[] }),
  ]);
  const ruleNames = new Map((rules ?? []).map((rule) => [rule.id, rule.name]));
  const eventNames = new Map((events ?? []).map((event) => [event.id, event.event_type]));
  const actionMap = new Map<string, Action[]>();
  for (const action of actions ?? []) actionMap.set(action.execution_id, [...(actionMap.get(action.execution_id) ?? []), action]);
  const metricsError = Boolean(pendingError || failedError || succeededError);
  const activeRules = (rules ?? []).filter((rule) => rule.enabled).length;

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="automations"
      canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={true}>
      <main className={"workspace-content " + styles.page}>
        <section className="workspace-intro">
          <p className="eyebrow">ORGANISATION / PILOTAGE INTELLIGENT</p>
          <h1>Automatisations.</h1>
          <p>Suivez les règles, les exécutions et les actions qui font avancer votre organisation.</p>
        </section>
        <section className={styles.metrics} aria-label="Indicateurs des automatisations">
          <article><span>Règles actives</span><strong>{activeRules}</strong><small>{rules?.length ?? 0} règle(s) enregistrée(s)</small></article>
          <article><span>Approbations en attente</span><strong>{metricsError ? "—" : pendingCount ?? 0}</strong><small>Décisions humaines requises</small></article>
          <article className={failedCount ? styles.warning : ""}><span>Exécutions en échec</span><strong>{metricsError ? "—" : failedCount ?? 0}</strong><small>À examiner</small></article>
          <article><span>Exécutions réussies</span><strong>{metricsError ? "—" : succeededCount ?? 0}</strong><small>Historique cumulé</small></article>
        </section>
        {metricsError ? <p className="auth-error">Certains indicateurs ne sont pas disponibles. Les données affichées ne sont pas estimées.</p> : null}
        <section className={"workspace-section " + styles.section}>
          <div className="workspace-section-heading">
            <div><p className="eyebrow">CONTRÔLE HUMAIN</p><h2>Approbations</h2></div>
            <Link href={"/app/" + organizationId + "/automations/approvals"} className={styles.backLink}>Ouvrir le centre →</Link>
          </div>
          <p className={styles.helper}>Les actions qui nécessitent une validation restent suspendues jusqu’à la décision d’un responsable autorisé.</p>
          <div className={styles.approvalShortcut}>
            <strong>{pendingError ? "—" : pendingCount ?? 0}</strong>
            <span>demande(s) en attente de décision</span>
            <Link href={"/app/" + organizationId + "/automations/approvals"}>Examiner les demandes</Link>
          </div>
        </section>
        <section className={"workspace-section " + styles.section}>
          <div className="workspace-section-heading">
            <div><p className="eyebrow">CONFIGURATION</p><h2>Règles d’automatisation</h2></div>
            <span>{rules?.length ?? 0} affichée(s)</span>
          </div>
          {rulesError ? <p className="auth-error">Les règles ne sont pas accessibles. Vérifiez les droits et les migrations.</p> : null}
          {!rules?.length && !rulesError ? <div className="workspace-empty"><p>Aucune règle d’automatisation n’est encore configurée.</p></div> : null}
          <div className={styles.ruleList}>
            {(rules ?? []).map((rule) => (
              <article className={styles.ruleCard} key={rule.id}>
                <div><span className={rule.enabled ? styles.enabled : styles.disabled}>{rule.enabled ? "Active" : "Désactivée"}</span><h3>{rule.name}</h3>
                  {rule.description ? <p>{rule.description}</p> : null}
                  <small>Créée le {formatDate(rule.created_at)} · {rule.current_version_id ? "Version publiée" : "Aucune version publiée"}</small>
                </div>
              </article>
            ))}
          </div>
        </section>
        <section className={"workspace-section " + styles.section}>
          <div className="workspace-section-heading"><div><p className="eyebrow">OBSERVABILITÉ</p><h2>Exécutions récentes</h2></div><span>{executionRows.length} affichée(s)</span></div>
          {executionsError || actionsError ? <p className="auth-error">L’historique des exécutions est incomplet ou indisponible.</p> : null}
          {!executionRows.length && !executionsError ? <div className="workspace-empty"><p>Aucune exécution enregistrée.</p></div> : null}
          <div className={styles.executionList}>
            {executionRows.map((execution) => {
              const executionActions = actionMap.get(execution.id) ?? [];
              return <article className={styles.executionCard} key={execution.id}>
                <div className={styles.executionTop}>
                  <div><span className={styles.stateBadge + " " + styles["state_" + execution.state]}>{executionLabels[execution.state] ?? execution.state}</span>
                    <h3>{ruleNames.get(execution.rule_id) ?? "Règle d’automatisation"}</h3>
                    <small>{eventNames.get(execution.event_id) ?? "Événement"} · {formatDate(execution.created_at)}</small>
                  </div>
                  {execution.failure_code ? <span className={styles.failureCode}>{execution.failure_code}</span> : null}
                </div>
                <ol className={styles.actionTimeline}>
                  {executionActions.map((action) => <li key={action.id}>
                    <span className={styles.actionDot + " " + styles["action_" + action.state]} />
                    <span>{actionLabels[action.action_type] ?? action.action_type}</span>
                    <small>{action.state}</small>
                    {action.failure_code ? <small className={styles.failureCode}>{action.failure_code}</small> : null}
                  </li>)}
                  {!executionActions.length ? <li><span>Actions non disponibles</span></li> : null}
                </ol>
              </article>;
            })}
          </div>
          {executionRows.length === 25 ? <p className={styles.limit}>Les 25 exécutions les plus récentes sont affichées.</p> : null}
        </section>
      </main>
    </WorkspaceShell>
  );
}
