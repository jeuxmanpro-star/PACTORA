import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BillingIdentityForm } from "../billing-identity-form";
import styles from "../billing.module.css";

export const dynamic = "force-dynamic";

type Plan = { id: string; code: string; name: string; description: string | null; display_order: number };
type Price = { id: string; plan_id: string; currency: string; amount_minor: number; billing_interval: string; interval_count: number; valid_until: string | null };
type Entitlement = {
  entitlement_key: string; value_type: "boolean" | "quantity"; unit: string | null;
  is_enabled: boolean; quantity_limit: number | null; is_unlimited: boolean;
  quantity_used: number; quantity_remaining: number | null; period_start: string; period_end: string;
};
type Subscription = {
  id: string; price_id: string; status: string; current_period_start: string | null;
  current_period_end: string | null; cancel_at_period_end: boolean; created_at: string;
};
type Invoice = { id: string; invoice_number: string; currency: string; total_minor: number; status: string; issue_date: string | null; due_date: string | null; paid_at: string | null };
type Attempt = { id: string; provider_code: string; amount_minor: number; currency: string; status: string; created_at: string; confirmed_at: string | null };

const statusLabels: Record<string, string> = {
  incomplete: "Incomplète", trialing: "Essai", active: "Active", past_due: "En retard",
  paused: "Suspendue", cancel_at_period_end: "Fin programmée", canceled: "Résiliée",
  expired: "Expirée", draft: "Brouillon", open: "À régler", paid: "Payée",
  void: "Annulée", uncollectible: "Irrécouvrable", created: "Créé", requires_action: "Action requise",
  processing: "En cours", succeeded: "Confirmé", failed: "Échoué",
  partially_refunded: "Partiellement remboursé", refunded: "Remboursé",
};

function money(amountMinor: number, currency: string) {
  const exponent = currency === "XOF" || currency === "XAF" ? 0 : 2;
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency, maximumFractionDigits: exponent }).format(amountMinor / (10 ** exponent));
}
function date(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));
}
function interval(price: Price | undefined) {
  if (!price) return "Période non précisée";
  if (price.billing_interval === "one_time") return "paiement unique";
  const unit = price.billing_interval === "year" ? "an" : "mois";
  return price.interval_count === 1 ? `/${unit}` : `tous les ${price.interval_count} ${unit}`;
}
function readableKey(value: string) {
  return value.replaceAll("_", " ").replaceAll(".", " · ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default async function PlatformBillingPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) notFound();

  const { data: organization, error: organizationError } = await supabase.from("organizations")
    .select("id,name,legal_name,country_code").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const [accountResult, plansResult] = await Promise.all([
    supabase.from("platform_billing_accounts").select("id,billing_email,legal_name,country_code")
      .eq("organization_id", organizationId).maybeSingle(),
    supabase.from("platform_billing_plans").select("id,code,name,description,display_order")
      .eq("is_active", true).order("display_order", { ascending: true }),
  ]);
  const account = accountResult.data;
  const plans = (plansResult.data ?? []) as Plan[];
  const planIds = plans.map((plan) => plan.id);
  const now = new Date().toISOString();
  const pricesResult = planIds.length
    ? await supabase.from("platform_billing_prices")
      .select("id,plan_id,currency,amount_minor,billing_interval,interval_count,valid_until")
      .in("plan_id", planIds).eq("is_active", true).lte("valid_from", now)
    : { data: [], error: null };
  const prices = ((pricesResult.data ?? []) as Price[]).filter((price) => !price.valid_until || price.valid_until > now);

  let subscriptions: Subscription[] = [];
  let invoices: Invoice[] = [];
  let attempts: Attempt[] = [];
  let entitlements: Entitlement[] = [];
  let currentSubscription: Subscription | null = null;
  let currentPrice: Price | undefined;
  let currentPlan: Plan | undefined;
  let billingReadError = Boolean(accountResult.error || plansResult.error || pricesResult.error);

  if (account?.id) {
    const [subscriptionResult, invoiceResult, attemptResult, entitlementResult] = await Promise.all([
      supabase.from("platform_subscriptions").select("id,price_id,status,current_period_start,current_period_end,cancel_at_period_end,created_at")
        .eq("billing_account_id", account.id).order("created_at", { ascending: false }).limit(8),
      supabase.from("platform_billing_invoices").select("id,invoice_number,currency,total_minor,status,issue_date,due_date,paid_at")
        .eq("billing_account_id", account.id).order("created_at", { ascending: false }).limit(12),
      supabase.from("platform_payment_attempts").select("id,provider_code,amount_minor,currency,status,created_at,confirmed_at")
        .eq("billing_account_id", account.id).order("created_at", { ascending: false }).limit(12),
      supabase.rpc("get_effective_platform_entitlements", { target_organization_id: organizationId }),
    ]);
    subscriptions = (subscriptionResult.data ?? []) as Subscription[];
    invoices = (invoiceResult.data ?? []) as Invoice[];
    attempts = (attemptResult.data ?? []) as Attempt[];
    entitlements = (entitlementResult.data ?? []) as Entitlement[];
    billingReadError ||= Boolean(subscriptionResult.error || invoiceResult.error || attemptResult.error || entitlementResult.error);

    currentSubscription = subscriptions.find((item) =>
      ["trialing", "active", "past_due", "paused", "cancel_at_period_end"].includes(item.status),
    ) ?? null;

    const historicalPriceIds = [...new Set(subscriptions.map((item) => item.price_id))];
    const historicalPricesResult = historicalPriceIds.length
      ? await supabase.from("platform_billing_prices")
        .select("id,plan_id,currency,amount_minor,billing_interval,interval_count,valid_until")
        .in("id", historicalPriceIds)
      : { data: [], error: null };
    const historicalPrices = (historicalPricesResult.data ?? []) as Price[];
    const historicalPlanIds = [...new Set(historicalPrices.map((price) => price.plan_id))];
    const historicalPlansResult = historicalPlanIds.length
      ? await supabase.from("platform_billing_plans")
        .select("id,code,name,description,display_order").in("id", historicalPlanIds)
      : { data: [], error: null };
    const historicalPlans = (historicalPlansResult.data ?? []) as Plan[];
    billingReadError ||= Boolean(historicalPricesResult.error || historicalPlansResult.error);
    currentPrice = historicalPrices.find((price) => price.id === currentSubscription?.price_id);
    currentPlan = historicalPlans.find((plan) => plan.id === currentPrice?.plan_id);
  }

  const catalog = plans.map((plan) => ({ plan, prices: prices.filter((price) => price.plan_id === plan.id) }))
    .filter((item) => item.prices.length > 0);

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="billing"
      canManageTeam canViewAudit canManageFinance>
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA / ABONNEMENT & FACTURATION</p>
          <h1>Votre espace de facturation.</h1>
          <p>Consultez votre abonnement PACTORA, les droits inclus, l’utilisation et les documents de facturation.</p>
        </section>

        {billingReadError ? <p role="alert" className={styles.error} style={{ marginBottom: 16 }}>Certaines données de facturation n’ont pas pu être chargées. Les informations indisponibles ne sont pas remplacées par des valeurs fictives.</p> : null}

        <div className={styles.billingGrid}>
          <section className={styles.panel}>
            <p className={styles.eyebrow}>01 / IDENTITÉ DE FACTURATION</p>
            <h2>Qui règle l’abonnement ?</h2>
            <p className={styles.panelLead}>Ces coordonnées concernent uniquement les services PACTORA facturés à votre organisation.</p>
            <BillingIdentityForm organizationId={organizationId}
              email={account?.billing_email ?? auth.user.email ?? ""}
              legalName={account?.legal_name ?? organization.legal_name ?? organization.name}
              countryCode={account?.country_code ?? organization.country_code ?? "BF"} />
          </section>

          <section className={styles.panel}>
            <p className={styles.eyebrow}>02 / ABONNEMENT ACTUEL</p>
            <div className={styles.subscriptionTop}>
              <div>
                <h2>Offre souscrite</h2>
                <p className={styles.panelLead}>État de l’accès aux services de la plateforme.</p>
              </div>
              {currentSubscription ? <span className={`${styles.status} ${currentSubscription.status === "active" || currentSubscription.status === "trialing" ? styles.statusActive : ""}`}>{statusLabels[currentSubscription.status] ?? currentSubscription.status}</span> : null}
            </div>
            {currentSubscription ? <>
              <p className={styles.planName}>{currentPlan?.name ?? "Offre non identifiée"}</p>
              {currentPrice ? <p className={styles.price}>{money(currentPrice.amount_minor, currentPrice.currency)} <small>{interval(currentPrice)}</small></p> : <p className={styles.panelLead}>Le tarif associé n’est pas accessible dans l’historique de facturation.</p>}
              <div className={styles.metaGrid}>
                <div><span>Début de période</span><strong>{date(currentSubscription.current_period_start)}</strong></div>
                <div><span>Fin de période</span><strong>{date(currentSubscription.current_period_end)}</strong></div>
                <div><span>Renouvellement</span><strong>{currentSubscription.cancel_at_period_end ? "Arrêt à l’échéance" : "Selon le contrat"}</strong></div>
                <div><span>Référence</span><strong>{currentSubscription.id.slice(0, 8).toUpperCase()}</strong></div>
              </div>
            </> : <div className={styles.empty}>Aucun abonnement actif ou en essai n’est enregistré pour cet espace. Le catalogue des offres est présenté ci-dessous lorsqu’il est configuré.</div>}
            <p className={styles.note}>Les paiements en ligne et les changements d’offre ne sont pas encore activés. Cette page n’ouvre aucune commande et ne simule aucun paiement.</p>
          </section>
        </div>

        <section className={styles.panel} style={{ marginTop: 16 }}>
          <p className={styles.eyebrow}>03 / DROITS & CONSOMMATION</p>
          <h2>Ce que votre abonnement autorise</h2>
          <p className={styles.panelLead}>Les droits sont calculés depuis l’abonnement courant et ses instantanés de période. Les données historiques ne sont pas réécrites.</p>
          {entitlements.length ? <div className={styles.entitlementList}>
            {entitlements.map((item) => {
              const percent = item.value_type === "quantity" && !item.is_unlimited && item.quantity_limit
                ? Math.min(100, (item.quantity_used / item.quantity_limit) * 100) : 0;
              return <div className={styles.entitlement} key={item.entitlement_key}>
                <div className={styles.entitlementHeading}>
                  <strong>{readableKey(item.entitlement_key)}</strong>
                  <span>{item.value_type === "boolean"
                    ? (item.is_enabled ? "Inclus" : "Non inclus")
                    : item.is_unlimited ? `${item.quantity_used.toLocaleString("fr-FR")} / illimité`
                    : `${item.quantity_used.toLocaleString("fr-FR")} / ${(item.quantity_limit ?? 0).toLocaleString("fr-FR")} ${item.unit ?? ""}`}</span>
                </div>
                {item.value_type === "quantity" && !item.is_unlimited
                  ? <div className={styles.meter} role="progressbar" aria-label={`Utilisation ${readableKey(item.entitlement_key)}`} aria-valuemin={0} aria-valuemax={item.quantity_limit ?? 0} aria-valuenow={item.quantity_used}><span style={{ width: `${percent}%` }} /></div>
                  : null}
              </div>;
            })}
          </div> : <div className={styles.empty}>Aucun droit d’abonnement effectif n’est disponible pour le moment. Les fonctions restent soumises aux autorisations habituelles de votre organisation.</div>}
        </section>

        <section className={styles.panel} style={{ marginTop: 16 }}>
          <div className="workspace-section-heading"><h2>Catalogue des offres</h2><span>Tarifs actuellement publiés</span></div>
          {catalog.length ? <div className={styles.catalogGrid}>
            {catalog.map(({ plan, prices: planPrices }) => <article className={styles.catalogCard} key={plan.id}>
              <h3>{plan.name}</h3>
              <p>{plan.description ?? "Offre PACTORA."}</p>
              {planPrices.map((price) => <div key={price.id}>
                <div className={styles.catalogPrice}>{money(price.amount_minor, price.currency)} <small>{interval(price)}</small></div>
              </div>)}
            </article>)}
          </div> : <div className={styles.empty}>Aucune offre publique n’est actuellement publiée dans le catalogue. Les tarifs ne sont pas inventés ni estimés.</div>}
          <p className={styles.pageFootnote}>Les prix sont affichés tels qu’ils sont configurés dans le catalogue PACTORA. Les taxes éventuelles, la disponibilité des moyens de paiement et les conditions commerciales devront être confirmées avant toute souscription.</p>
        </section>

        <section className={styles.panel} style={{ marginTop: 16 }}>
          <div className="workspace-section-heading"><h2>Historique des factures</h2><span>{invoices.length} document(s)</span></div>
          {invoices.length ? <div className={styles.tableWrap}><table className={styles.table}>
            <thead><tr><th>Référence</th><th>Émission</th><th>Échéance</th><th>Montant</th><th>État</th></tr></thead>
            <tbody>{invoices.map((invoice) => <tr key={invoice.id}>
              <td><strong>{invoice.invoice_number}</strong></td><td>{date(invoice.issue_date)}</td><td>{date(invoice.due_date)}</td>
              <td>{money(invoice.total_minor, invoice.currency)}</td><td>{statusLabels[invoice.status] ?? invoice.status}</td>
            </tr>)}</tbody>
          </table></div> : <div className={styles.empty}>Aucune facture PACTORA n’est encore disponible.</div>}
        </section>

        <section className={styles.panel} style={{ marginTop: 16 }}>
          <div className="workspace-section-heading"><h2>Tentatives de paiement</h2><span>{attempts.length} opération(s)</span></div>
          {attempts.length ? <div className={styles.tableWrap}><table className={styles.table}>
            <thead><tr><th>Date</th><th>Prestataire</th><th>Montant</th><th>État</th><th>Confirmation</th></tr></thead>
            <tbody>{attempts.map((attempt) => <tr key={attempt.id}>
              <td>{date(attempt.created_at)}</td><td><strong>{attempt.provider_code}</strong></td>
              <td>{money(attempt.amount_minor, attempt.currency)}</td><td>{attempt.status === "canceled" ? "Annulé" : statusLabels[attempt.status] ?? attempt.status}</td>
              <td>{date(attempt.confirmed_at)}</td>
            </tr>)}</tbody>
          </table></div> : <div className={styles.empty}>Aucune tentative de paiement enregistrée.</div>}
        </section>
      </main>
    </WorkspaceShell>
  );
}
