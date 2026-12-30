import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { formatMinorAmount } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PlatformBillingIdentityForm } from "./billing-identity-form";
import styles from "./subscription.module.css";

export const dynamic = "force-dynamic";
type BillingAccount = { id: string; billing_email: string; legal_name: string; country_code: string };
type Subscription = { id: string; price_id: string; status: string; current_period_start: string | null; current_period_end: string | null; cancel_at_period_end: boolean; created_at: string };
type Invoice = { id: string; invoice_number: string; currency: string; total_minor: number | string; status: string; issue_date: string | null; due_date: string | null; paid_at: string | null; created_at: string };
type Attempt = { id: string; invoice_id: string; provider_code: string; amount_minor: number | string; currency: string; status: string; confirmed_at: string | null; created_at: string };
type Plan = { id: string; code: string; name: string; description: string | null };
type Price = { id: string; plan_id: string; currency: string; amount_minor: number | string; billing_interval: "month" | "year" | "one_time"; interval_count: number; version: number; valid_from: string; valid_until: string | null };

const subscriptionLabels: Record<string, string> = {
  incomplete: "En attente", trialing: "Période d’essai", active: "Actif", past_due: "Paiement en retard",
  paused: "Suspendu", cancel_at_period_end: "Fin programmée", canceled: "Résilié", expired: "Expiré",
};
const invoiceLabels: Record<string, string> = { draft: "Brouillon", open: "À régler", paid: "Payée", void: "Annulée", uncollectible: "Irrécouvrable" };
const attemptLabels: Record<string, string> = { created: "Créée", requires_action: "Action requise", processing: "En cours", succeeded: "Confirmée", failed: "Échouée", canceled: "Annulée", partially_refunded: "Partiellement remboursée", refunded: "Remboursée" };

function dateLabel(value: string | null | undefined, locale: string, timeZone: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(date);
}
function intervalLabel(price: Price): string {
  if (price.billing_interval === "one_time") return "Paiement unique";
  if (price.billing_interval === "month") return price.interval_count === 1 ? "Par mois" : "Tous les " + price.interval_count + " mois";
  return price.interval_count === 1 ? "Par an" : "Tous les " + price.interval_count + " ans";
}

export default async function PlatformSubscriptionPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) notFound();

  const { data: organization, error: organizationError } = await supabase.from("organizations")
    .select("id,name,legal_name,contact_email,country_code,currency_code,locale,timezone")
    .eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const { data: accountData, error: accountError } = await supabase.from("platform_billing_accounts")
    .select("id,billing_email,legal_name,country_code").eq("organization_id", organizationId).maybeSingle();
  const account = accountData as BillingAccount | null;
  const accountId = account?.id ?? "00000000-0000-0000-0000-000000000000";

  const [subscriptionResult, invoiceResult, attemptResult, planResult] = await Promise.all([
    supabase.from("platform_subscriptions").select("id,price_id,status,current_period_start,current_period_end,cancel_at_period_end,created_at").eq("billing_account_id", accountId).order("created_at", { ascending: false }).limit(10),
    supabase.from("platform_billing_invoices").select("id,invoice_number,currency,total_minor,status,issue_date,due_date,paid_at,created_at").eq("billing_account_id", accountId).order("created_at", { ascending: false }).limit(25),
    supabase.from("platform_payment_attempts").select("id,invoice_id,provider_code,amount_minor,currency,status,confirmed_at,created_at").eq("billing_account_id", accountId).order("created_at", { ascending: false }).limit(25),
    supabase.from("platform_billing_plans").select("id,code,name,description").eq("is_active", true).order("display_order", { ascending: true }),
  ]);

  const subscriptions = (subscriptionResult.data ?? []) as Subscription[];
  const invoices = (invoiceResult.data ?? []) as Invoice[];
  const attempts = (attemptResult.data ?? []) as Attempt[];
  const plans = (planResult.data ?? []) as Plan[];
  const planIds = plans.map((plan) => plan.id);
  const subscriptionPriceIds = [...new Set(subscriptions.map((subscription) => subscription.price_id))];
  const [catalogPriceResult, subscriptionPriceResult] = await Promise.all([
    supabase.from("platform_billing_prices").select("id,plan_id,currency,amount_minor,billing_interval,interval_count,version,valid_from,valid_until")
      .in("plan_id", planIds.length ? planIds : ["00000000-0000-0000-0000-000000000000"])
      .eq("currency", organization.currency_code).eq("is_active", true),
    supabase.from("platform_billing_prices").select("id,plan_id,currency,amount_minor,billing_interval,interval_count,version,valid_from,valid_until")
      .in("id", subscriptionPriceIds.length ? subscriptionPriceIds : ["00000000-0000-0000-0000-000000000000"]),
  ]);
  const now = Date.now();
  const catalogPrices = ((catalogPriceResult.data ?? []) as Price[]).filter((price) =>
    Date.parse(price.valid_from) <= now && (!price.valid_until || Date.parse(price.valid_until) > now),
  );
  const subscriptionPrices = (subscriptionPriceResult.data ?? []) as Price[];
  const subscriptionPlanIds = [...new Set(subscriptionPrices.map((price) => price.plan_id))];
  const subscriptionPlanResult = await supabase.from("platform_billing_plans").select("id,name")
    .in("id", subscriptionPlanIds.length ? subscriptionPlanIds : ["00000000-0000-0000-0000-000000000000"]);
  const subscriptionPlans = (subscriptionPlanResult.data ?? []) as { id: string; name: string }[];
  const currentSubscription = subscriptions.find((subscription) =>
    ["trialing", "active", "past_due", "paused", "cancel_at_period_end"].includes(subscription.status),
  ) ?? subscriptions[0] ?? null;
  const currentPrice = currentSubscription ? subscriptionPrices.find((price) => price.id === currentSubscription.price_id) : null;
  const currentPlan = currentPrice ? subscriptionPlans.find((plan) => plan.id === currentPrice.plan_id) : null;
  const loadError = accountError || subscriptionResult.error || invoiceResult.error || attemptResult.error || planResult.error
    || catalogPriceResult.error || subscriptionPriceResult.error || subscriptionPlanResult.error;

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="subscription" canManageTeam canViewAudit canManageFinance>
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">ADMINISTRATION / PACTORA</p>
          <h1>Abonnement & facturation.</h1>
          <p>Gérez l’identité utilisée pour les services PACTORA et consultez l’état de votre abonnement et de son historique.</p>
        </section>
        {loadError ? <p className={styles.error} role="alert">Certaines données de facturation n’ont pas pu être chargées. Réessayez plus tard ; aucun état de paiement n’est supposé.</p> : null}

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">IDENTITÉ DE FACTURATION</p><h2>Votre compte PACTORA</h2></div></div>
          <p className={styles.notice}>Cette identité concerne uniquement les services et abonnements PACTORA. Elle est distincte des coordonnées commerciales et des factures que votre organisation émet à ses propres clients.</p>
          <PlatformBillingIdentityForm organizationId={organizationId} initial={{
            billingEmail: account?.billing_email ?? organization.contact_email ?? auth.user.email ?? "",
            legalName: account?.legal_name ?? organization.legal_name ?? organization.name,
            countryCode: account?.country_code ?? organization.country_code,
          }} />
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">ABONNEMENT</p><h2>État de votre accès PACTORA</h2></div></div>
          {currentSubscription ? <div className={styles.cards}>
            <article className={styles.card}>
              <p>OFFRE ENREGISTRÉE</p><h3>{currentPlan?.name ?? "Offre PACTORA"}</h3>
              {currentPrice ? <strong className={styles.amount}>{formatMinorAmount(currentPrice.amount_minor, currentPrice.currency)}</strong> : null}
              {currentPrice ? <p>{intervalLabel(currentPrice)} · version tarifaire {currentPrice.version}</p> : null}
              <div className={styles.meta}><span className={styles.pill}>{subscriptionLabels[currentSubscription.status] ?? currentSubscription.status}</span>{currentSubscription.cancel_at_period_end ? <span className={styles.pill}>Résiliation programmée</span> : null}</div>
            </article>
            <article className={styles.card}>
              <p>PÉRIODE ACTUELLE</p>
              <h3>{dateLabel(currentSubscription.current_period_start, organization.locale, organization.timezone)} — {dateLabel(currentSubscription.current_period_end, organization.locale, organization.timezone)}</h3>
              <p>Les droits d’accès sont calculés côté serveur selon l’état de l’abonnement et la période validée.</p>
            </article>
          </div> : <p className={styles.empty}>Aucun abonnement PACTORA n’est actuellement enregistré pour cette organisation.</p>}
          <p className={styles.notice}>Les paiements en ligne et la souscription autonome ne sont pas encore activés. Cet écran ne déclenche aucune transaction et ne confirme aucun paiement.</p>
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">OFFRES DISPONIBLES</p><h2>Catalogue dans votre devise</h2></div></div>
          {plans.length > 0 && catalogPrices.length > 0 ? <div className={styles.cards}>
            {plans.map((plan) => {
              const prices = catalogPrices.filter((price) => price.plan_id === plan.id);
              if (!prices.length) return null;
              return <article className={styles.card} key={plan.id}>
                <h3>{plan.name}</h3><p>{plan.description ?? "Offre de services PACTORA."}</p>
                {prices.map((price) => <div key={price.id}>
                  <strong className={styles.amount}>{formatMinorAmount(price.amount_minor, price.currency)}</strong>
                  <p>{intervalLabel(price)} · version {price.version}</p>
                </div>)}
              </article>;
            })}
          </div> : <p className={styles.empty}>Aucune offre active n’est publiée dans la devise {organization.currency_code}. Les tarifs ne sont pas inventés ni convertis automatiquement.</p>}
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">HISTORIQUE</p><h2>Factures PACTORA</h2></div></div>
          {invoices.length ? <div className={styles.tableWrap}><table className={styles.table}>
            <thead><tr><th>Référence</th><th>Émission</th><th>Échéance</th><th>Montant</th><th>État</th><th>Payée le</th></tr></thead>
            <tbody>{invoices.map((invoice) => <tr key={invoice.id}>
              <td>{invoice.invoice_number}</td><td>{dateLabel(invoice.issue_date, organization.locale, organization.timezone)}</td>
              <td>{dateLabel(invoice.due_date, organization.locale, organization.timezone)}</td>
              <td>{formatMinorAmount(invoice.total_minor, invoice.currency)}</td><td>{invoiceLabels[invoice.status] ?? invoice.status}</td>
              <td>{dateLabel(invoice.paid_at, organization.locale, organization.timezone)}</td>
            </tr>)}</tbody>
          </table></div> : <p className={styles.empty}>Aucune facture PACTORA enregistrée.</p>}
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">PAIEMENTS</p><h2>Tentatives de règlement</h2></div></div>
          {attempts.length ? <div className={styles.tableWrap}><table className={styles.table}>
            <thead><tr><th>Prestataire</th><th>Montant</th><th>État</th><th>Créée le</th><th>Confirmée le</th></tr></thead>
            <tbody>{attempts.map((attempt) => <tr key={attempt.id}>
              <td>{attempt.provider_code.toUpperCase()}</td><td>{formatMinorAmount(attempt.amount_minor, attempt.currency)}</td>
              <td>{attemptLabels[attempt.status] ?? attempt.status}</td>
              <td>{dateLabel(attempt.created_at, organization.locale, organization.timezone)}</td>
              <td>{dateLabel(attempt.confirmed_at, organization.locale, organization.timezone)}</td>
            </tr>)}</tbody>
          </table></div> : <p className={styles.empty}>Aucune tentative de paiement enregistrée.</p>}
        </section>
      </main>
    </WorkspaceShell>
  );
}
