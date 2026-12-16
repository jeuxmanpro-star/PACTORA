import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { automationRuleStatus } from "@/lib/automation-studio";
import { AutomationRuleForm } from "./automation-form";
import { setAutomationRuleEnabledAction } from "./actions";
import styles from "./automations.module.css";

export const dynamic = "force-dynamic";

type EventChoice = { event_type: string; description: string };
type Member = { user_id: string; display_name: string | null; role: string };
type Rule = { id: string; name: string; description: string | null; enabled: boolean; current_version_id: string | null; updated_at: string };
type Version = { id: string; rule_id: string; version_number: number; trigger_config: { event_type?: string }; condition_tree: { children?: unknown[] }; actions: Array<{ type?: string; title?: string }> ; published_at: string | null };
type Execution = { id: string; rule_id: string; state: string; created_at: string; finished_at: string | null; failure_code: string | null };

const actionLabels: Record<string, string> = { create_task: "Créer une tâche", in_app_notice: "Notification interne", request_approval: "Demande d’approbation" };
const stateLabels: Record<string, string> = { queued: "En attente", evaluating: "Évaluation", awaiting_approval: "En attente d’approbation", running: "En cours", succeeded: "Réussie", partially_succeeded: "Partielle", failed: "Échec", cancelled: "Annulée", expired: "Expirée" };
function dateLabel(value: string, timezone: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(date) : "Date indisponible";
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

  const { data: organization, error: organizationError } = await supabase.from("organizations")
    .select("id,name,timezone").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const [eventResult, memberResult, ruleResult, executionResult] = await Promise.all([
    supabase.from("automation_event_catalog").select("event_type,description").eq("enabled", true).order("event_type") as unknown as Promise<{ data: EventChoice[] | null; error: { message: string } | null }>,
    supabase.from("organization_memberships").select("user_id,role").eq("organization_id", organizationId).eq("status", "active").order("role") as unknown as Promise<{ data: Array<{ user_id: string; role: string }> | null; error: { message: string } | null }>,
    supabase.from("automation_rules").select("id,name,description,enabled,current_version_id,updated_at").eq("organization_id", organizationId).order("updated_at", { ascending: false }) as unknown as Promise<{ data: Rule[] | null; error: { message: string } | null }>,
    supabase.from("automation_executions").select("id,rule_id,state,created_at,finished_at,failure_code").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(30) as unknown as Promise<{ data: Execution[] | null; error: { message: string } | null }>,
  ]);

  const rules = ruleResult.data ?? [];
  const ruleIds = rules.map(rule => rule.id);
  const versionResult = ruleIds.length
    ? await supabase.from("automation_rule_versions").select("id,rule_id,version_number,trigger_config,condition_tree,actions,published_at").eq("organization_id", organizationId).in("rule_id", ruleIds).order("version_number", { ascending: false }) as unknown as { data: Version[] | null; error: { message: string } | null }
    : { data: [] as Version[], error: null };
  const versions = versionResult.data ?? [];
  const versionById = new Map(versions.map(version => [version.id, version]));
  const ruleNames = new Map(rules.map(rule => [rule.id, rule.name]));
  const memberIds = (memberResult.data ?? []).map(member => member.user_id);
  const { data: profiles } = memberIds.length
    ? await supabase.from("profiles").select("user_id,display_name").in("user_id", memberIds)
    : { data: [] as { user_id: string; display_name: string | null }[] };
  const names = new Map((profiles ?? []).map(profile => [profile.user_id, profile.display_name]));
  const members: Member[] = (memberResult.data ?? []).map(member => ({ ...member, display_name: names.get(member.user_id) ?? null }));
  const executions = executionResult.data ?? [];
  const activeCount = rules.filter(rule => rule.enabled).length;
  const failedCount = executions.filter(execution => ["failed", "partially_succeeded"].includes(execution.state)).length;

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="automations" canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={true}>
    <main className={"workspace-content " + styles["automation-page"]}>
      <section className="workspace-intro">
        <p className="eyebrow">ORGANISATION / AUTOMATISATION MÉTIER</p>
        <h1>Faites travailler vos processus.</h1>
        <p>Déclenchez des actions à partir des événements de votre organisation, avec des règles versionnées et un historique consultable.</p>
      </section>

      <section className={styles["automation-metrics"]} aria-label="Indicateurs des automatisations">
        <article className={styles["automation-metric"]}><span>Règles enregistrées</span><strong>{rules.length}</strong></article>
        <article className={styles["automation-metric"]}><span>Règles actives</span><strong>{activeCount}</strong></article>
        <article className={styles["automation-metric"]}><span>Exécutions récentes</span><strong>{executions.length}</strong></article>
        <article className={styles["automation-metric"]}><span>Exécutions en anomalie</span><strong>{failedCount}</strong></article>
      </section>

      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">CONSTRUCTEUR VISUEL</p><h2>Nouvelle automatisation</h2></div><span>Sans code</span></div>
        {eventResult.error || memberResult.error ? <p className="auth-error">Impossible de charger les déclencheurs ou les membres.</p> : null}
        {!eventResult.data?.length ? <div className={styles["automation-empty"]}>Aucun événement métier n’est actuellement disponible.</div> : <AutomationRuleForm organizationId={organizationId} events={eventResult.data} members={members}/>}
        <p className={styles["automation-footnote"]}>Les règles sont publiées en versions immuables. La première version du studio expose les déclencheurs autorisés, les conditions simples et les actions internes disponibles.</p>
      </section>

      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">CONFIGURATION ACTIVE</p><h2>Vos règles</h2></div><span>{rules.length} règle(s)</span></div>
        {ruleResult.error || versionResult.error ? <p className="auth-error">Les règles n’ont pas pu être chargées.</p> : null}
        {!rules.length && !ruleResult.error ? <div className={styles["automation-empty"]}>Aucune règle créée. Votre première automatisation apparaîtra ici.</div> : null}
        <div className={styles["automation-rule-list"]}>
          {rules.map(rule => {
            const version = rule.current_version_id ? versionById.get(rule.current_version_id) : undefined;
            const status = automationRuleStatus(rule.enabled, version?.published_at ?? null);
            const actionName = version?.actions?.map(action => actionLabels[action.type ?? ""] ?? "Action").join(" · ") ?? "Aucune action";
            const eventName = version?.trigger_config?.event_type ?? "Déclencheur indisponible";
            const conditions = version?.condition_tree?.children?.length ? "Condition personnalisée" : "Sans condition supplémentaire";
            return <article className={styles["automation-rule-card"]} key={rule.id}>
              <div>
                <div className={styles["automation-rule-meta"]}>
                  <span className={styles["automation-pill"] + " " + styles[status.tone]}>{status.label}</span>
                  <span className={styles["automation-pill"]}>Version {version?.version_number ?? "—"}</span>
                  <span className={styles["automation-pill"]}>{eventName}</span>
                </div>
                <h3>{rule.name}</h3>
                <p>{rule.description || conditions} · {actionName} · Modifiée le {dateLabel(rule.updated_at, organization.timezone || "UTC")}</p>
              </div>
              <form action={setAutomationRuleEnabledAction} className={styles["automation-rule-toggle"]}>
                <input type="hidden" name="organizationId" value={organizationId}/>
                <input type="hidden" name="ruleId" value={rule.id}/>
                <input type="hidden" name="shouldEnable" value={rule.enabled ? "false" : "true"}/>
                <button type="submit" data-pause={rule.enabled ? "true" : "false"} disabled={!version?.published_at}>{rule.enabled ? "Mettre en pause" : "Activer"}</button>
              </form>
            </article>;
          })}
        </div>
      </section>

      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">TRAÇABILITÉ</p><h2>Exécutions récentes</h2></div><span>30 dernières</span></div>
        {executionResult.error ? <p className="auth-error">L’historique des exécutions n’a pas pu être chargé.</p> : null}
        {!executions.length && !executionResult.error ? <div className={styles["automation-empty"]}>Aucune exécution pour le moment. Les prochaines transitions métier éligibles apparaîtront ici après le passage du worker.</div> : null}
        <div className={styles["automation-run-list"]}>
          {executions.map(execution => <article className={styles["automation-run-row"]} key={execution.id}>
            <div><strong>{ruleNames.get(execution.rule_id) ?? "Règle supprimée"}</strong><small>{dateLabel(execution.created_at, organization.timezone || "UTC")}{execution.failure_code ? " · " + execution.failure_code : ""}</small></div>
            <span className={styles["automation-run-state"] + " " + styles[execution.state]}>{stateLabels[execution.state] ?? execution.state}</span>
          </article>)}
        </div>
      </section>
    </main>
  </WorkspaceShell>;
}
