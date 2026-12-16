import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import styles from "./automations.module.css";
import { RetryDeadLetterForm, RetryExecutionForm } from "./operations-forms";
import { RetryDeadLetterForm, RetryExecutionForm } from "./operations-forms";

export const dynamic = "force-dynamic";

type Rule = { id: string; name: string; description: string | null; enabled: boolean; current_version_id: string | null; created_at: string };
type Execution = { id: string; rule_id: string; rule_version_id: string; event_id: string; state: string; created_at: string; started_at: string | null; finished_at: string | null; failure_code: string | null };
type Action = { id: string; execution_id: string; ordinal: number; action_type: string; state: string; failure_code: string | null };
type DeadLetter = { id: string; event_type: string; subject_type: string; attempts: number; last_error_code: string | null; created_at: string };
type FailedExecution = { id: string; rule_id: string; state: string; failure_code: string | null; created_at: string; failed_action_count: number };
type OperationsSnapshot = {
  dead_letter_count: number;
  failed_execution_count: number;
  partial_execution_count: number;
  dead_letters: DeadLetter[];
  failed_executions: FailedExecution[];
};
type OperationsSnapshot = {
  dead_letter_count: number;
  failed_execution_count: number;
  partial_execution_count: number;
  dead_letters: Array<{ id: string; event_type: string; subject_type: string; attempts: number; last_error_code: string | null; created_at: string }>;
  failed_executions: Array<{ id: string; rule_id: string; state: string; failure_code: string | null; created_at: string; failed_action_count: number }>;
};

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
    { data: operations, error: operationsError },
    { data: operationsData, error: operationsError },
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
    supabase.rpc("get_automation_operations_snapshot", { target_organization_id: organizationId })
      .returns<OperationsSnapshot>(),
    supabase.rpc("get_automation_operations_snapshot", { target_organization_id: organizationId }),
  ]);
  if (!organization) notFound();

  const operations = operationsData as OperationsSnapshot | null;
  const executionRows = executions ?? [];
  const executionIds = executionRows.map((row) => row.id);
  const { data: actions, error: actionsError } = executionIds.length
    ? await supabase.from("automation_execution_actions").select("id,execution_id,ordinal,action_type,state,failure_code")
      .eq("organization_id", organizationId).in("execution_id", executionIds).order("ordinal").returns<Action[]>()
    : { data: [] as Action[], error: null };
  const ruleNames = new Map((rules ?? []).map((rule) => [rule.id, rule.name]));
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
            <Link href={"/app/" + organizationId + "/automations/new"} className={styles.backLink}>+ Créer une règle</Link>
          </div>
          {rulesError ? <p className="auth-error">Les règles ne sont pas accessibles. Vérifiez les droits et les migrations.</p> : null}
          {!rules?.length && !rulesError ? <div className="workspace-empty"><p>Aucune règle d’automatisation n’est encore configurée.</p></div> : null}
          <div className={styles.ruleList}>
            {(rules ?? []).map((rule) => (
              <article className={styles.ruleCard} key={rule.id}>
                <div><span className={rule.enabled ? styles.enabled : styles.disabled}>{rule.enabled ? "Active" : "Désactivée"}</span><h3>{rule.name}</h3>
                  {rule.description ? <p>{rule.description}</p> : null}
                  <small>Créée le {formatDate(rule.created_at)} · {rule.current_version_id ? "Version courante disponible" : "Aucune version publiée"}</small>
                </div>
                <Link href={"/app/" + organizationId + "/automations/" + rule.id + "/edit"} className={styles.backLink}>Modifier la règle →</Link>
              </article>
            ))}
          </div>
        </section>
        <section className={"workspace-section " + styles.section}>
          <div className="workspace-section-heading">
            <div><p className="eyebrow">CENTRE DES OPÉRATIONS</p><h2>Incidents et reprises</h2></div>
            <span>Accès responsables uniquement</span>
          </div>
          {operationsError ? <p className="auth-error">Le centre des opérations est indisponible. Aucune action de reprise n’est proposée sans vérification des droits.</p> : null}
          {!operationsError && operations ? <>
            <div className={styles.operationsMetrics}>
              <article><span>Événements en dead letter</span><strong>{operations.dead_letter_count}</strong></article>
              <article><span>Exécutions en échec</span><strong>{operations.failed_execution_count}</strong></article>
              <article><span>Exécutions partielles</span><strong>{operations.partial_execution_count}</strong></article>
            </div>
            <div className={styles.recoveryGrid}>
              <div>
                <h3>Événements à reprendre</h3>
                {!operations.dead_letters.length ? <p className={styles.emptyRecovery}>Aucun événement en dead letter.</p> : null}
                {operations.dead_letters.map((event) => <article className={styles.recoveryCard} key={event.id}>
                  <div><strong>{event.event_type}</strong><small>{event.subject_type} · {formatDate(event.created_at)}</small>
                    <small>{event.attempts} tentative(s) · {event.last_error_code ?? "Code indisponible"}</small></div>
                  <RetryDeadLetterForm organizationId={organizationId} eventId={event.id} />
                </article>)}
                {operations.dead_letter_count > operations.dead_letters.length ? <p className={styles.limit}>Les 10 événements les plus récents sont affichés.</p> : null}
              </div>
              <div>
                <h3>Exécutions à réparer</h3>
                {!operations.failed_executions.length ? <p className={styles.emptyRecovery}>Aucune exécution nécessitant une reprise.</p> : null}
                {operations.failed_executions.map((execution) => <article className={styles.recoveryCard} key={execution.id}>
                  <div><strong>{execution.state === "partially_succeeded" ? "Réussite partielle" : "Échec d’exécution"}</strong>
                    <small>{execution.failed_action_count} action(s) en échec · {formatDate(execution.created_at)}</small>
                    <small>{execution.failure_code ?? "Code indisponible"}</small></div>
                  {execution.failed_action_count > 0
                    ? <RetryExecutionForm organizationId={organizationId} executionId={execution.id} />
                    : <span className={styles.noRetry}>Aucune action relançable</span>}
                </article>)}
                {operations.failed_execution_count + operations.partial_execution_count > operations.failed_executions.length
                  ? <p className={styles.limit}>Les 10 exécutions les plus récentes sont affichées.</p> : null}
              </div>
            </div>
          </> : null}
        </section>
        <section className={"workspace-section " + styles.section}>
          <div className="workspace-section-heading">
            <div><p className="eyebrow">FIABILITÉ / RÉCUPÉRATION</p><h2>Opérations à traiter</h2></div>
            <span>{operationsError ? "Indisponible" : (operations?.dead_letter_count ?? 0) + (operations?.failed_execution_count ?? 0) + (operations?.partial_execution_count ?? 0) + " élément(s)"}</span>
          </div>
          {operationsError ? <p className="auth-error">Le centre de récupération n’est pas disponible. Vérifiez les migrations et les droits de responsable.</p> : null}
          {!operationsError && !operations?.dead_letters?.length && !operations?.failed_executions?.length
            ? <div className="workspace-empty"><p>Aucun événement bloqué ni aucune exécution en échec à récupérer.</p></div>
            : null}
          {operations?.dead_letters?.length ? <>
            <div className={styles.operationsHeading}><h3>Événements en file morte</h3><span>{operations.dead_letter_count} au total · 10 derniers affichés</span></div>
            <div className={styles.operationsList}>
              {operations.dead_letters.map((event) => <article className={styles.operationsCard} key={event.id}>
                <div><strong>{event.event_type}</strong><small>{event.subject_type} · {formatDate(event.created_at)}</small>
                  <small>{event.attempts} tentative(s) · {event.last_error_code ?? "Erreur non précisée"}</small></div>
                <RetryDeadLetterForm organizationId={organizationId} eventId={event.id} />
              </article>)}
            </div>
          </> : null}
          {operations?.failed_executions?.length ? <>
            <div className={styles.operationsHeading}><h3>Exécutions en échec ou partielles</h3><span>{operations.failed_execution_count + operations.partial_execution_count} au total · 10 dernières affichées</span></div>
            <div className={styles.operationsList}>
              {operations.failed_executions.map((execution) => <article className={styles.operationsCard} key={execution.id}>
                <div><strong>{ruleNames.get(execution.rule_id) ?? "Règle d’automatisation"}</strong>
                  <small>{execution.state === "partially_succeeded" ? "Partiellement réussie" : "Échec"} · {formatDate(execution.created_at)}</small>
                  <small>{execution.failure_code ?? "Échec d’action"} · {execution.failed_action_count} action(s) en échec</small></div>
                {execution.failed_action_count > 0
                  ? <RetryExecutionForm organizationId={organizationId} executionId={execution.id} />
                  : <span className={styles.recoveryUnavailable}>Aucune action relançable</span>}
              </article>)}
            </div>
          </> : null}
          <p className={styles.helper}>Les relances sont réservées aux responsables actifs, contrôlées par l’état en base et inscrites dans le journal d’audit. Les actions déjà réussies ne sont pas rejouées.</p>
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
                    <small>Événement métier · {formatDate(execution.created_at)}</small>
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
