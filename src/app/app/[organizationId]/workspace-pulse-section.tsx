import Link from "next/link";
import { calculateWorkspacePulse, type PulseBalance, type PulseInvoice, type PulseOpportunity } from "@/lib/workspace-pulse";
import { buildWorkspaceSignals } from "@/lib/workspace-signals";
import { formatMinorAmount } from "@/lib/money";
import { readAllPages } from "@/lib/paginated-query";
import { getOrganizationContext } from "@/lib/supabase/organization-context";

type SupabaseServerClient = Awaited<ReturnType<typeof getOrganizationContext>>["supabase"];

type WorkspacePulseSectionProps = {
  supabase: SupabaseServerClient;
  organizationId: string;
  currency: string;
  today: string;
};

const LEDGER_ROW_LIMIT = 10_000;

/**
 * Financial detail reads are deliberately deferred behind the dashboard's
 * Suspense boundary. The rest of the workspace can stream while payment,
 * credit-note and refund totals are being loaded.
 */
export async function WorkspacePulseSection({
  supabase,
  organizationId,
  currency,
  today,
}: WorkspacePulseSectionProps) {
  const [accountResult, balanceResult, invoiceResult, opportunityResult] = await Promise.all([
    readAllPages((from, to) => supabase.from("cash_accounts").select("id,currency")
      .eq("organization_id", organizationId).eq("status", "active")
      .order("id", { ascending: true }).range(from, to), { maxRows: 1_000 }),
    readAllPages((from, to) => supabase.from("cash_account_balances").select("account_id,balance_minor")
      .eq("organization_id", organizationId).order("account_id", { ascending: true })
      .range(from, to), { maxRows: 1_000 }),
    readAllPages((from, to) => supabase.from("sales_documents").select("id,total_minor,currency,due_date,status")
      .eq("organization_id", organizationId).eq("document_type", "invoice")
      .in("status", ["sent", "accepted", "partially_paid", "overdue"])
      .order("id", { ascending: true }).range(from, to), { maxRows: 2_000 }),
    readAllPages((from, to) => supabase.from("crm_opportunities").select("id,amount_minor,currency_code,probability,stage")
      .eq("organization_id", organizationId).not("stage", "in", "(won,lost)")
      .order("id", { ascending: true }).range(from, to), { maxRows: 1_000 }),
  ]);
  const accounts = accountResult.data;
  const balanceRows = balanceResult.data;
  const invoiceRows = invoiceResult.data as PulseInvoice[];
  const opportunityRows = opportunityResult.data as PulseOpportunity[];
  const invoiceIds = invoiceRows.map((invoice) => invoice.id);
  const horizon = new Date(`${today}T00:00:00.000Z`);
  horizon.setUTCDate(horizon.getUTCDate() + 30);
  const horizonDate = horizon.toISOString().slice(0, 10);

  const [paymentsResult, creditsResult, refundsResult, { data: obligations, error: obligationsError },
    { data: contracts, error: contractsError }] = await Promise.all([
    invoiceIds.length ? readAllPages((from, to) => supabase.from("sales_payments")
      .select("sales_document_id,amount_minor").eq("organization_id", organizationId)
      .in("sales_document_id", invoiceIds).order("id", { ascending: true }).range(from, to),
      { maxRows: LEDGER_ROW_LIMIT }) : Promise.resolve({ data: [], error: null, truncated: false }),
    invoiceIds.length ? readAllPages((from, to) => supabase.from("sales_documents")
      .select("credited_invoice_id,total_minor").eq("organization_id", organizationId)
      .eq("document_type", "credit_note").eq("status", "sent")
      .in("credited_invoice_id", invoiceIds).order("id", { ascending: true }).range(from, to),
      { maxRows: LEDGER_ROW_LIMIT }) : Promise.resolve({ data: [], error: null, truncated: false }),
    invoiceIds.length ? readAllPages((from, to) => supabase.from("sales_refunds")
      .select("sales_document_id,amount_minor").eq("organization_id", organizationId)
      .in("sales_document_id", invoiceIds).order("id", { ascending: true }).range(from, to),
      { maxRows: LEDGER_ROW_LIMIT }) : Promise.resolve({ data: [], error: null, truncated: false }),
    supabase.from("contract_obligations").select("id,contract_id,title,status,due_date,obligation_type")
      .eq("organization_id", organizationId).in("status", ["open", "in_progress"])
      .not("due_date", "is", null).lte("due_date", horizonDate)
      .order("due_date", { ascending: true }).limit(501),
    supabase.from("contracts").select("id,contract_number,status")
      .eq("organization_id", organizationId).eq("status", "active").limit(501),
  ]);

  const { data: payments, error: paymentsError, truncated: paymentsTruncated } = paymentsResult;
  const { data: credits, error: creditsError, truncated: creditsTruncated } = creditsResult;
  const { data: refunds, error: refundsError, truncated: refundsTruncated } = refundsResult;
  // Explicit ranges prevent PostgREST's default row cap from hiding financial
  // rows. No score is shown if any source is partial or exceeds its safety cap.
  const pulseError = accountResult.error || accountResult.truncated
    || balanceResult.error || balanceResult.truncated
    || invoiceResult.error || invoiceResult.truncated
    || opportunityResult.error || opportunityResult.truncated
    || paymentsError || paymentsTruncated || creditsError || creditsTruncated
    || refundsError || refundsTruncated
    ? new Error("Les sources financières sont indisponibles ou dépassent la limite de calcul.") : null;
  const contractSignalError = Boolean(obligationsError || contractsError)
    || (obligations?.length ?? 0) > 500 || (contracts?.length ?? 0) > 500;
  const pulse = calculateWorkspacePulse({
    currency,
    today,
    accounts,
    balances: balanceRows,
    invoices: invoiceRows,
    payments,
    credits,
    refunds,
    opportunities: opportunityRows,
  });

  return (
    <section className="workspace-section pactora-pulse-card" aria-labelledby="pactora-pulse-score-title">
      <div className="workspace-section-heading">
        <div><p className="eyebrow">PACTORA PULSE · INDICATEUR BÊTA</p><h2 id="pactora-pulse-score-title">Santé opérationnelle</h2></div>
        {!pulseError && <div className="pulse-score"><strong>{pulse.score === null ? "—" : <>{pulse.score}<small>/100</small></>}</strong><span>{pulse.band}</span></div>}
      </div>
      {pulseError ? <p className="auth-error">Le Pulse est indisponible : certaines sources financières ne répondent pas ou dépassent la limite de couverture. Aucun score incomplet n’est présenté.</p> : <>
        <div className="pulse-signal-grid">
          <article><span>TRÉSORERIE AFFECTÉE</span><strong>{formatMinorAmount(pulse.cash, currency)}</strong><small>{pulse.accountCount} compte(s) actif(s) · {currency}</small></article>
          <article><span>CRÉANCES OUVERTES</span><strong>{formatMinorAmount(pulse.receivables, currency)}</strong><small>{formatMinorAmount(pulse.overdue, currency)} en retard</small></article>
          <article><span>PIPELINE PONDÉRÉ</span><strong>{formatMinorAmount(pulse.pipeline, currency)}</strong><small>{pulse.opportunityCount} opportunité(s) active(s)</small></article>
        </div>
        {pulse.score !== null ? <div className="pulse-score-track" role="img" aria-label={`Indice opérationnel bêta : ${pulse.score} sur 100`}><span style={{ width: pulse.score + "%" }} /></div> : <p className="pulse-method-note">Créez ou reliez un compte de trésorerie pour initialiser un score. Les indicateurs disponibles restent consultables ci-dessous.</p>}
        {pulse.score !== null && <div className="pulse-score-breakdown" aria-label="Détail du calcul de l’indice">
          <div className="pulse-score-breakdown-heading"><strong>Comment le score est calculé</strong><span>100 points maximum</span></div>
          {([
            { key: "cash", label: "Trésorerie", detail: "Solde agrégé des comptes actifs", factor: pulse.scoreBreakdown.cash },
            { key: "receivables", label: "Créances", detail: "Part des créances nettes non échues", factor: pulse.scoreBreakdown.receivables },
            { key: "pipeline", label: "Pipeline CRM", detail: "Opportunités pondérées par leur probabilité", factor: pulse.scoreBreakdown.pipeline },
          ] as const).map(({ key, label, detail, factor }) => <div className="pulse-score-factor" key={key}>
            <div className="pulse-score-factor-copy"><strong>{label}</strong><small>{detail}</small></div>
            <div className="pulse-score-factor-meter" role="img" aria-label={label + " : " + factor.score + " points sur " + factor.max}><span style={{ width: (factor.score / factor.max * 100) + "%" }} /></div>
            <b>{factor.score}<small>/{factor.max}</small></b>
          </div>)}
        </div>}
        <p className="pulse-method-note">Indice bêta indicatif calculé à partir des soldes de trésorerie connus, des créances nettes après paiements/avoirs/remboursements et du pipeline CRM pondéré. Il n’intègre pas encore les dettes fournisseurs, les échéances contractuelles ni les engagements hors trésorerie : ce n’est pas un diagnostic comptable. Devise analysée : {currency}.</p>
        <div className="pulse-links"><Link href={`/app/${organizationId}/cash`}>Trésorerie ↗</Link><Link href={`/app/${organizationId}/receivables`}>Créances ↗</Link><Link href={`/app/${organizationId}/crm`}>Pipeline CRM ↗</Link></div>
        <section className="pactora-signal" aria-labelledby="pactora-signal-title">
          <div className="pactora-signal-heading">
            <div><p className="eyebrow">PACTORA SIGNAL · RADAR OPÉRATIONNEL</p><h3 id="pactora-signal-title">Les prochaines actions utiles</h3></div>
            <span>{contractSignalError ? "Couverture contrats indisponible" : "Finances et contrats actifs"}</span>
          </div>
          <ol className="pactora-signal-list">
            {buildWorkspaceSignals(pulse, organizationId, contractSignalError ? undefined : {
              today,
              obligations: (obligations ?? []).slice(0, 500),
              contracts: (contracts ?? []).slice(0, 500),
            }).map((signal) => (
              <li className={`pactora-signal-item is-${signal.tone}`} key={signal.id}>
                <span className="pactora-signal-priority" aria-hidden="true">{signal.tone === "attention" ? "!" : signal.tone === "positive" ? "✓" : "↗"}</span>
                <div><strong>{signal.title}</strong><p>{signal.detail}</p></div>
                <Link href={signal.href}>{signal.action}<span aria-hidden="true"> ↗</span></Link>
              </li>
            ))}
          </ol>
          <p className="pactora-signal-footnote">Règles explicables, sans génération automatique ni modification de vos données. Vérifiez chaque signal dans son module source.</p>
        </section>
      </>}
    </section>
  );
}
