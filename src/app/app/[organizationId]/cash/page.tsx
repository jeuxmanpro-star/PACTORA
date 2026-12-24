import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { ArchiveCashAccountForm, AttributeCashMovementForm, CashAccountForm, CashTransferForm } from "../cash-forms";

export const dynamic = "force-dynamic";

type CashAccount = {
  id: string;
  name: string;
  account_type: string;
  currency: string;
  opening_balance_minor: number | string;
  opening_balance_date: string;
  status: "active" | "archived";
};
type CashBalance = {
  account_id: string;
  balance_minor: number | string;
  movement_total_minor: number | string;
};
type CashMovement = {
  account_id: string;
  movement_id: string;
  movement_date: string;
  movement_type: string;
  direction: "in" | "out";
  amount_minor: number | string;
  currency: string;
  description: string;
  reference: string | null;
  source_type: string;
};
type CashTransfer = {
  id: string;
  source_account_id: string;
  destination_account_id: string;
  amount_minor: number | string;
  currency: string;
  transfer_date: string;
  reference: string | null;
};
type UnattributedMovement = {
  source_type: "sales_payment" | "sales_refund" | "expense_payment";
  source_id: string;
  movement_date: string;
  direction: "in" | "out";
  amount_minor: number | string;
  currency: string;
  description: string;
  reference: string | null;
};

const accountTypeLabels: Record<string, string> = {
  cash: "Caisse / espèces",
  bank: "Compte bancaire",
  mobile_money: "Mobile Money",
  card_clearing: "Règlement carte",
  other: "Autre compte",
};

export default async function CashPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();

  const { data: organization, error: organizationError } = await supabase.from("organizations")
    .select("id,name,currency_code,timezone").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const [{ data: accountRows, error: accountsError }, { data: balanceRows, error: balancesError }, { data: transferRows, error: transfersError }, { data: movementRows, error: movementsError }, { data: unattributedRows, error: unattributedError }] = await Promise.all([
    supabase.from("cash_accounts")
      .select("id,name,account_type,currency,opening_balance_minor,opening_balance_date,status")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }) as unknown as Promise<{data: CashAccount[] | null; error: {message:string} | null}>,
    supabase.from("cash_account_balances")
      .select("account_id,balance_minor,movement_total_minor")
      .eq("organization_id", organizationId) as unknown as Promise<{data: CashBalance[] | null; error: {message:string} | null}>,
    supabase.from("cash_transfers")
      .select("id,source_account_id,destination_account_id,amount_minor,currency,transfer_date,reference")
      .eq("organization_id", organizationId).order("transfer_date", { ascending: false }).limit(30) as unknown as Promise<{data: CashTransfer[] | null; error: {message:string} | null}>,
    supabase.from("cash_account_movements")
      .select("account_id,movement_id,movement_date,movement_type,direction,amount_minor,currency,description,reference,source_type")
      .eq("organization_id", organizationId).order("movement_date", { ascending: false }).limit(50) as unknown as Promise<{data: CashMovement[] | null; error: {message:string} | null}>,
    supabase.from("cash_unattributed_movements")
      .select("source_type,source_id,movement_date,direction,amount_minor,currency,description,reference")
      .eq("organization_id", organizationId).order("movement_date", { ascending: false }).limit(100) as unknown as Promise<{data: UnattributedMovement[] | null; error: {message:string} | null}>,
  ]);

  const receiptPaymentIds = [...new Set([
    ...(movementRows ?? []).filter(row => row.source_type === "sales_payment").map(row => row.movement_id),
    ...(unattributedRows ?? []).filter(row => row.source_type === "sales_payment").map(row => row.source_id),
  ])];
  const { data: receiptRows } = receiptPaymentIds.length
    ? await supabase.from("payment_receipts").select("id,sales_payment_id,receipt_number")
        .eq("organization_id", organizationId).in("sales_payment_id", receiptPaymentIds)
    : { data: [] };
  const receiptsByPayment = new Map((receiptRows ?? []).map(receipt => [receipt.sales_payment_id, receipt]));

  const todayParts = new Intl.DateTimeFormat("en-CA", { timeZone: organization.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${todayParts.find(part => part.type === "year")?.value}-${todayParts.find(part => part.type === "month")?.value}-${todayParts.find(part => part.type === "day")?.value}`;
  const accounts = accountRows ?? [];
  const balances = new Map((balanceRows ?? []).map(row => [row.account_id, row]));
  const accountNames = new Map(accounts.map(account => [account.id, account.name]));
  const activeAccounts = accounts.filter(account => account.status === "active");
  const balanceError = accountsError ?? balancesError ?? transfersError ?? movementsError ?? unattributedError;
  const currencyTotals = new Map<string, bigint>();
  if (!balanceError) {
    for (const account of accounts) {
      const balance = balances.get(account.id);
      if (!balance) continue;
      currencyTotals.set(account.currency, (currencyTotals.get(account.currency) ?? 0n) + BigInt(String(balance.balance_minor)));
    }
  }

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="cash" canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance>
    <main className="workspace-content cash-page">
      <WorkspaceModuleRail organizationId={organizationId} active="treasury" showOperations={["owner", "admin"].includes(membership.role)} />
      <section className="workspace-intro">
        <p className="eyebrow">PILOTAGE FINANCIER / TRÉSORERIE</p>
        <h1>Vos comptes, en mouvement.</h1>
        <p>Suivez les soldes réellement attribués, les encaissements, les décaissements et les transferts entre comptes.</p>
      </section>

      {balanceError ? <section className="workspace-section"><p className="auth-error">Les données de trésorerie ne sont pas disponibles. Vérifiez que la migration de trésorerie est appliquée et que les autorisations sont actives.</p></section> : <>
        <section className="workspace-section cash-reconciliation-entry">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">CONTRÔLE BANCAIRE</p><h2>Rapprocher un relevé</h2></div>
          <div className="cash-actions"><Link className="cash-reconciliation-link" href={`/app/${organizationId}/cash/reconciliation`}>Ouvrir le rapprochement ↗</Link><Link className="cash-reconciliation-link" href={`/app/${organizationId}/cash/forecast`}>Prévisions de trésorerie ↗</Link></div>
        </div>
        <p>Importez un relevé CSV, associez les opérations aux mouvements du grand livre et clôturez une période après vérification des écarts.</p>
      </section>

      <section className="cash-total-strip" aria-label="Trésorerie totale par devise">
          {[...currencyTotals.entries()].map(([currency, total]) => <article key={currency}><small>TRÉSORERIE AFFECTÉE · {currency}</small><strong>{formatMinorAmount(total, currency)}</strong><span>Somme des comptes actifs et archivés</span></article>)}
          {currencyTotals.size === 0 && <p>Aucun solde de compte à afficher.</p>}
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">COMPTES FINANCIERS</p><h2>Comptes de l’organisation</h2></div><span>{accounts.length} compte(s)</span></div>
          {accounts.length ? <div className="cash-account-grid">{accounts.map(account => {
            const balance = balances.get(account.id);
            return <article className="cash-account-card" key={account.id}>
              <div className="cash-account-heading"><span className="cash-account-type">{accountTypeLabels[account.account_type] ?? account.account_type}</span><span className={account.status === "active" ? "cash-state cash-state-active" : "cash-state"}>{account.status === "active" ? "Actif" : "Archivé"}</span></div>
              <h3>{account.name}</h3>
              <strong className="cash-account-balance">{balance ? formatMinorAmount(BigInt(String(balance.balance_minor)), account.currency) : formatMinorAmount(BigInt(String(account.opening_balance_minor)), account.currency)}</strong>
              <div className="cash-account-meta"><span>Solde initial : {formatMinorAmount(BigInt(String(account.opening_balance_minor)), account.currency)}</span><span>Depuis le {account.opening_balance_date}</span></div>
              {account.status === "active" && <ArchiveCashAccountForm organizationId={organizationId} accountId={account.id}/>}
            </article>;
          })}</div> : <div className="workspace-empty"><h3>Aucun compte de trésorerie.</h3><p>Créez votre première caisse, votre compte bancaire ou votre portefeuille Mobile Money. Le solde initial doit correspondre à un montant réellement constaté.</p></div>}
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">RAPPROCHEMENT HISTORIQUE</p><h2>Mouvements sans compte</h2></div><span>{unattributedRows?.length ?? 0} à traiter</span></div>
          {unattributedRows?.length ? <div className="cash-unattributed-list">{unattributedRows.map(movement => <article className="cash-unattributed-row" key={movement.source_type + ":" + movement.source_id}>
            <div className="cash-unattributed-main">
              <div className="cash-unattributed-heading"><strong>{movement.description}</strong><span className={movement.direction === "in" ? "cash-movement-in" : "cash-movement-out"}>{movement.direction === "in" ? "Entrée" : "Sortie"}</span></div>
              <p>{movement.movement_date}{movement.reference ? " · " + movement.reference : ""} · {movement.source_type === "sales_payment" ? "Encaissement" : movement.source_type === "sales_refund" ? "Remboursement" : "Décaissement"}</p>
              <b>{formatMinorAmount(BigInt(String(movement.amount_minor)), movement.currency)}</b>
              {movement.source_type === "sales_payment" && receiptsByPayment.get(movement.source_id) && <Link href={`/app/${organizationId}/receipts/${receiptsByPayment.get(movement.source_id)!.id}`}>Voir le reçu {receiptsByPayment.get(movement.source_id)!.receipt_number} ↗</Link>}
            </div>
            <AttributeCashMovementForm organizationId={organizationId} sourceType={movement.source_type} sourceId={movement.source_id} currency={movement.currency} accounts={activeAccounts}/>
          </article>)}</div> : <div className="workspace-empty"><p>Aucun mouvement historique en attente de rattachement. Les prochaines écritures peuvent être affectées directement lors de leur saisie.</p></div>}
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">JOURNAL DE TRÉSORERIE</p><h2>Mouvements récents</h2></div><span>{movementRows?.length ?? 0} affiché(s)</span></div>
          {movementRows?.length ? <div className="cash-movement-list">{movementRows.map((movement, index) => <article className="cash-movement-row" key={movement.source_type + ":" + movement.movement_id + ":" + movement.account_id + ":" + index}>
            <span className={movement.direction === "in" ? "cash-movement-direction is-in" : "cash-movement-direction is-out"}>{movement.direction === "in" ? "+" : "−"}</span>
            <div className="cash-movement-description"><strong>{movement.description}</strong><span>{accountNames.get(movement.account_id) ?? "Compte"} · {movement.movement_date}{movement.reference ? " · " + movement.reference : ""}</span></div>
            <div className="cash-movement-value">
              <b className={movement.direction === "in" ? "cash-movement-in" : "cash-movement-out"}>{movement.direction === "in" ? "+" : "−"}{formatMinorAmount(BigInt(String(movement.amount_minor)), movement.currency)}</b>
              {movement.source_type === "sales_payment" && receiptsByPayment.get(movement.movement_id) && <Link href={`/app/${organizationId}/receipts/${receiptsByPayment.get(movement.movement_id)!.id}`}>Reçu {receiptsByPayment.get(movement.movement_id)!.receipt_number} ↗</Link>}
            </div>
          </article>)}</div> : <div className="workspace-empty"><p>Aucun mouvement affecté à un compte. Les encaissements et décaissements apparaîtront ici lorsqu’ils seront enregistrés avec un compte financier.</p></div>}
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">MOUVEMENTS INTERNES</p><h2>Transférer entre comptes</h2></div><span>Sans effet sur le total</span></div>
          {activeAccounts.length >= 2 ? <div className="workspace-create"><CashTransferForm organizationId={organizationId} accounts={activeAccounts} today={today}/></div> : <div className="workspace-empty"><p>Créez au moins deux comptes actifs dans la même devise pour enregistrer un transfert interne.</p></div>}
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">HISTORIQUE DES TRANSFERTS</p><h2>Transferts enregistrés</h2></div><span>{transferRows?.length ?? 0} affiché(s)</span></div>
          {transferRows?.length ? <div className="cash-transfer-list">{transferRows.map(transfer => <article className="cash-transfer-row" key={transfer.id}>
            <div><strong>{accountNames.get(transfer.source_account_id) ?? "Compte source"}</strong><span>vers</span><strong>{accountNames.get(transfer.destination_account_id) ?? "Compte destinataire"}</strong><small>{transfer.transfer_date}{transfer.reference ? " · " + transfer.reference : ""}</small></div>
            <b>{formatMinorAmount(BigInt(String(transfer.amount_minor)), transfer.currency)}</b>
          </article>)}</div> : <div className="workspace-empty"><p>Aucun transfert enregistré.</p></div>}
        </section>
        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">OUVERTURE D’UN COMPTE</p><h2>Ajouter un compte</h2></div><span>Devise par défaut : {organization.currency_code}</span></div>
          <div className="workspace-create"><CashAccountForm organizationId={organizationId} currency={organization.currency_code} today={today}/></div>
        </section>
        <p className="cash-footnote">Les soldes sont calculés depuis les mouvements effectivement enregistrés et affectés à un compte. Les paiements historiques non affectés restent dans la file de rapprochement jusqu’à leur attribution contrôlée. Les prévisions, les factures non encaissées et les dépenses non payées ne modifient jamais ces soldes.</p>
      </>}
    </main>
  </WorkspaceShell>;
}
