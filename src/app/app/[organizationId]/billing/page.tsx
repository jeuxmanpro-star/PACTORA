import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { startOrganizationTrialAction } from "./actions";

export const dynamic = "force-dynamic";

const errorMessages: Record<string, string> = {
  invalid: "L’espace demandé est invalide.",
  service: "Le service de données est momentanément indisponible.",
  forbidden: "Seul le propriétaire ou un administrateur peut gérer l’abonnement.",
  already_used: "Cet espace a déjà bénéficié de sa période d’essai.",
  not_eligible: "Cet espace ne peut pas démarrer un essai depuis son offre actuelle.",
  unavailable: "L’essai n’a pas pu être activé. Vérifiez l’état de l’abonnement.",
};

export default async function OrganizationBillingPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ billing_error?: string; billing_success?: string }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect("/auth/sign-in");
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (membership?.status !== "active") notFound();
  const canManageBilling = ["owner", "admin"].includes(membership.role);

  const [{ data: organization }, { data: subscription }, { data: plans }, { data: entitlements }] = await Promise.all([
    supabase.from("organizations").select("id,name,currency_code").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_subscriptions")
      .select("id,plan_key,status,trial_started_at,trial_ends_at,current_period_end,cancel_at_period_end")
      .eq("organization_id", organizationId).maybeSingle(),
    supabase.from("subscription_plans").select("plan_key,display_name,description,trial_enabled,entitlements").eq("is_public", true).order("sort_order"),
    supabase.rpc("get_organization_entitlements", { target_organization_id: organizationId }),
  ]);

  if (!organization || !subscription) notFound();
  const currentPlan = (plans ?? []).find((plan) => plan.plan_key === subscription.plan_key);
  const trialExpired = subscription.status === "trialing" && Boolean(subscription.trial_ends_at) && new Date(subscription.trial_ends_at as string) <= new Date();
  const effectivePlan = trialExpired ? (plans ?? []).find((plan) => plan.plan_key === "free") : currentPlan;
  const trialAvailable = subscription.plan_key === "free" && subscription.status === "active";
  const trialEnd = subscription.trial_ends_at
    ? new Date(subscription.trial_ends_at).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })
    : null;

  return (
    <WorkspaceShell
      organizationId={organizationId}
      organizationName={organization.name}
      active="billing"
      canManageTeam={canManageBilling}
      canViewAudit={canManageBilling}
      canManageFinance={canManageBilling}
    >
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">ORGANISATION / ABONNEMENT</p>
          <h1>Votre formule PACTORA.</h1>
          <p>Gérez l’offre qui donne accès aux fonctionnalités de cet espace. Cette facturation est indépendante de vos ventes, factures clients et comptes de trésorerie.</p>
        </section>

        {query.billing_error && <p className="auth-error" role="alert">{errorMessages[query.billing_error] ?? errorMessages.unavailable}</p>}
        {query.billing_success === "trial_started" && <p className="team-governance-note" role="status">L’essai Équipe de 14 jours est activé. Aucun moyen de paiement n’a été enregistré et aucun prélèvement automatique n’est programmé.</p>}

        <section className="workspace-section">
          <div className="workspace-section-heading">
            <div><p className="eyebrow">FORMULE ACTUELLE</p><h2>{effectivePlan?.display_name ?? "Essentiel"}</h2></div>
            <span>{trialExpired ? "Essai terminé — formule Essentiel" : subscription.status === "trialing" && trialEnd ? `Essai jusqu’au ${trialEnd}` : subscription.status === "active" ? "Actif" : subscription.status}</span>
          </div>
          <p>{effectivePlan?.description ?? "Votre espace utilise la formule de base."}</p>
          {subscription.status === "trialing" && trialEnd && !trialExpired && (
            <p className="team-governance-note">Période d’essai : accès étendu jusqu’au {trialEnd}. À son expiration, les droits reviennent automatiquement à la formule Essentiel tant qu’aucun abonnement payant n’a été activé.</p>
          )}
          {trialExpired && <p className="team-governance-note">La période d’essai est terminée. Les droits de cet espace sont revenus à la formule Essentiel.</p>}
          {subscription.cancel_at_period_end && <p className="team-governance-note">La résiliation est programmée à la fin de la période en cours.</p>}
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">DROITS EFFECTIFS</p><h2>Capacités de cet espace</h2></div></div>
          <div className="organization-list">
            <article className="organization-card"><div><h3>Membres</h3><p>{entitlements?.max_members === -1 ? "Illimité" : `Jusqu’à ${entitlements?.max_members ?? 2} membres`}</p></div></article>
            <article className="organization-card"><div><h3>Documents</h3><p>{entitlements?.max_documents_month === -1 ? "Volume illimité" : `Jusqu’à ${entitlements?.max_documents_month ?? 50} documents par mois`}</p></div></article>
            <article className="organization-card"><div><h3>Prévisualisation enrichie des liens</h3><p>{entitlements?.link_previews ? "Incluse" : "Non incluse"}</p></div></article>
            <article className="organization-card"><div><h3>Gestion avancée des contrats</h3><p>{entitlements?.advanced_contracts ? "Incluse" : "Non incluse"}</p></div></article>
            <article className="organization-card"><div><h3>Identité visuelle personnalisée</h3><p>{entitlements?.custom_branding ? "Incluse" : "Non incluse"}</p></div></article>
          </div>
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">OFFRES DISPONIBLES</p><h2>Choisir une formule</h2></div></div>
          <div className="organization-list">
            {(plans ?? []).map((plan) => (
              <article className="organization-card" key={plan.plan_key}>
                <div><h3>{plan.display_name}</h3><p>{plan.description}</p></div>
                <span className="organization-role">{plan.plan_key === subscription.plan_key ? "Formule actuelle" : plan.trial_enabled ? "Essai disponible" : "Formule de base"}</span>
              </article>
            ))}
          </div>
          {canManageBilling && trialAvailable ? (
            <form action={startOrganizationTrialAction} className="workspace-create">
              <input type="hidden" name="organizationId" value={organizationId} />
              <p className="eyebrow">ESSAI GRATUIT</p>
              <h3>Découvrir la formule Équipe pendant 14 jours.</h3>
              <p>Aucun paiement n’est demandé pour démarrer. L’essai est accordé une seule fois par organisation et ne se transforme pas automatiquement en abonnement payant.</p>
              <button className="primary-link" type="submit">Activer l’essai Équipe <span aria-hidden="true">↗</span></button>
            </form>
          ) : !canManageBilling ? (
            <p className="team-governance-note">Seuls le propriétaire et les administrateurs peuvent modifier l’abonnement.</p>
          ) : null}
          <p className="team-governance-note">Les tarifs, le paiement en ligne, les renouvellements payants et les portails de facturation seront activés après validation des prix et des prestataires de paiement. Aucune transaction réelle n’est simulée à ce stade.</p>
        </section>
      </main>
    </WorkspaceShell>
  );
}
