import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ApprovalDecisionForm } from "../approval-forms";
import styles from "../automations.module.css";

export const dynamic = "force-dynamic";

type Approval = {
  id: string;
  title: string;
  description: string | null;
  state: string;
  requested_by: string;
  approver_user_id: string | null;
  expires_at: string;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
};

const stateLabels: Record<string, string> = {
  pending: "À examiner", approved: "Approuvée", rejected: "Rejetée",
  expired: "Expirée", cancelled: "Annulée",
};

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date)
    : "Date indisponible";
}

export default async function AutomationApprovalsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();

  const [{ data: organization }, { data: approvals, error }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("automation_approvals")
      .select("id,title,description,state,requested_by,approver_user_id,expires_at,created_at,decided_at,decision_note")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(100)
      .returns<Approval[]>(),
  ]);
  if (!organization) notFound();
  const rows = approvals ?? [];
  const pending = rows.filter((row) => row.state === "pending");
  const pendingUserIds = [...new Set(pending.flatMap((row) => [row.requested_by, ...(row.approver_user_id ? [row.approver_user_id] : [])]))];
  const { data: profiles } = pendingUserIds.length
    ? await supabase.from("profiles").select("user_id,display_name").in("user_id", pendingUserIds)
    : { data: [] as { user_id: string; display_name: string | null }[] };
  const names = new Map((profiles ?? []).map((profile) => [profile.user_id, profile.display_name || "Membre"]));

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="approvals"
      canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={true}>
      <main className={"workspace-content " + styles.page}>
        <section className="workspace-intro">
          <p className="eyebrow">AUTOMATISATIONS / CONTRÔLE HUMAIN</p>
          <h1>Centre d’approbation.</h1>
          <p>Examinez les actions sensibles avant que les automatisations puissent continuer.</p>
        </section>
        <section className={styles.metrics} aria-label="Indicateurs d’approbation">
          <article><span>En attente</span><strong>{pending.length}</strong><small>Demandes à examiner</small></article>
          <article><span>Approuvées</span><strong>{rows.filter((row) => row.state === "approved").length}</strong><small>Décisions favorables</small></article>
          <article><span>Rejetées</span><strong>{rows.filter((row) => row.state === "rejected").length}</strong><small>Actions arrêtées</small></article>
          <article><span>Expirées</span><strong>{rows.filter((row) => row.state === "expired").length}</strong><small>Délais dépassés</small></article>
        </section>
        <section className={"workspace-section " + styles.section}>
          <div className="workspace-section-heading">
            <div><p className="eyebrow">FILE DE VALIDATION</p><h2>Demandes récentes</h2></div>
            <Link href={"/app/" + organizationId + "/automations"} className={styles.backLink}>← Vue d’ensemble</Link>
          </div>
          {error ? <p className="auth-error">Le registre des approbations n’est pas accessible. Vérifiez la migration et les droits de lecture.</p> : null}
          {!rows.length && !error ? <div className="workspace-empty"><p>Aucune demande d’approbation pour le moment.</p></div> : null}
          <div className={styles.approvalList}>
            {rows.map((row) => (
              <article className={styles.approvalCard} key={row.id}>
                <div className={styles.approvalHeading}>
                  <div><span className={styles.stateBadge + " " + styles["state_" + row.state]}>{stateLabels[row.state] ?? row.state}</span><h3>{row.title}</h3></div>
                  <small>Créée le {formatDate(row.created_at)}</small>
                </div>
                {row.description ? <p className={styles.description}>{row.description}</p> : null}
                <div className={styles.approvalMeta}>
                  <span>Demandée par <strong>{names.get(row.requested_by) ?? "Responsable de règle"}</strong></span>
                  <span>Échéance <strong>{formatDate(row.expires_at)}</strong></span>
                  {row.approver_user_id ? <span>Assignée à <strong>{names.get(row.approver_user_id) ?? "Responsable désigné"}</strong></span> : <span>Décideurs <strong>Responsables actifs</strong></span>}
                </div>
                {row.state === "pending" ? <ApprovalDecisionForm organizationId={organizationId} approvalId={row.id} /> : (
                  <div className={styles.decisionSummary}>
                    <strong>{stateLabels[row.state] ?? row.state}</strong>
                    {row.decided_at ? <span> · {formatDate(row.decided_at)}</span> : null}
                    {row.decision_note ? <p>{row.decision_note}</p> : null}
                  </div>
                )}
              </article>
            ))}
          </div>
          {rows.length === 100 ? <p className={styles.limit}>Les 100 demandes les plus récentes sont affichées.</p> : null}
        </section>
      </main>
    </WorkspaceShell>
  );
}
