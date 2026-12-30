import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { dateInTimeZone } from "@/lib/date-in-time-zone";
import { ACCOUNTING_MAPPING_KEYS, buildTrialBalanceRows, isEligibleAccountingMappingAccount, parseAccountingFilters } from "@/lib/accounting";
import {
  createCustomAccountingAccount,
  installSyscohadaChart,
  processPendingAccounting,
  reverseAccountingJournalEntry,
  saveAccountingMapping,
} from "./actions";
import { ManualJournalForm } from "./manual-journal-form";
import "./accounting.css";

export const dynamic = "force-dynamic";

const mappingLabels: Record<string, string> = {
  customer_receivable: "Créances clients · 41",
  sales_revenue: "Ventes · 70",
  output_tax: "Taxes collectées · 44",
  cash: "Espèces / caisse · 57",
  bank: "Banque · 52",
  mobile_money: "Monnaie électronique · 55",
  card_clearing: "Compensation cartes",
  cheque_clearing: "Compensation chèques",
  other_treasury: "Autres comptes de trésorerie",
  supplier_payable: "Fournisseurs · 40",
  expense_cost: "Achats et charges · 60",
};
const statusLabels: Record<string, string> = {
  posted: "Comptabilisée",
  reversed: "Contre-passée",
  pending_configuration: "Configuration requise",
};
const sourceLabels: Record<string, string> = {
  sales_invoice: "Facture client",
  sales_payment: "Encaissement client",
  sales_credit_note: "Avoir client",
  sales_refund: "Remboursement client",
  supplier_expense: "Dépense fournisseur",
  expense_payment: "Décaissement fournisseur",
  supplier_credit_note: "Avoir fournisseur",
  supplier_refund: "Remboursement fournisseur",
  manual: "Écriture manuelle",
  reversal: "Contre-passation",
};

const errorMessages: Record<string, string> = {
  mapping: "La correspondance n’a pas été enregistrée. Vérifiez le compte choisi et vos droits.",
  process: "Le traitement des écritures en attente a échoué. Vérifiez les comptes configurés.",
  chart: "Le plan de comptes n’a pas pu être installé. Vérifiez vos droits.",
  account: "Le compte n’a pas pu être créé. Vérifiez que le code est unique (2 à 12 chiffres) et l’intitulé valide.",
  journal: "L’écriture n’a pas été comptabilisée. Vérifiez la date, les comptes imputables actifs et le libellé.",
  journalUnbalanced: "L’écriture a été refusée : le total des débits doit être strictement égal au total des crédits.",
  reversal: "La contre-passation n’a pas pu être effectuée. Vérifiez que la pièce est comptabilisée et pas déjà contre-passée.",
  invalid: "Les données envoyées sont invalides.",
};

type Account = { id: string; account_code: string; account_name: string; account_class: number; account_type: string; is_active: boolean; is_postable: boolean };
type Mapping = { mapping_key: string; account_id: string };
type Balance = { account_id: string; currency: string | null; debit_total_minor: string | number; credit_total_minor: string | number; net_balance_minor: string | number };
type Journal = { id: string; journal_number: number | string; entry_date: string; description: string; currency: string; status: string; source_type: string | null; reversal_of: string | null };
type LedgerLine = { journal_id: string; line_id: string; line_number: number; account_code: string; account_name: string; side: "debit" | "credit"; amount_minor: string | number; memo: string | null };
type PendingItem = { id: string; source_type: string; source_id: string; created_at: string };
type QueryError = { message: string } | null;
type ListResult<T> = { data: T[] | null; error: QueryError };

function accountingHref(params: Record<string, string>) {
  return `/accounting?${new URLSearchParams(params).toString()}`;
}

export default async function AccountingPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ saved?: string; processed?: string; installed?: string; posted?: string; reversed?: string; accountCreated?: string; currency?: string; status?: string; error?: string }>;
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
  const canManage = ["owner", "admin", "manager"].includes(membership.role);
  const { data: organization, error: orgError } = await supabase
    .from("organizations")
    .select("id,name,currency_code,timezone")
    .eq("id", organizationId)
    .maybeSingle();
  if (orgError || !organization) notFound();

  const filters = parseAccountingFilters(query, organization.currency_code);

  const baseJournalQuery = () => {
    let q = supabase
      .from("accounting_journals")
      .select("id,journal_number,entry_date,description,currency,status,source_type,reversal_of")
      .eq("organization_id", organizationId);
    if (filters.status === "all") q = q.in("status", ["posted", "reversed"]);
    else q = q.eq("status", filters.status);
    return q.order("entry_date", { ascending: false }).order("journal_number", { ascending: false }).limit(30);
  };

  const [
    accountsResult,
    mappingsResult,
    balancesResult,
    journalsResult,
    pendingCountResult,
    pendingListResult,
  ] = (await Promise.all([
    supabase.from("accounting_accounts").select("id,account_code,account_name,account_class,account_type,is_active,is_postable").eq("organization_id", organizationId).order("account_code").limit(2000),
    supabase.from("accounting_account_mappings").select("mapping_key,account_id").eq("organization_id", organizationId),
    supabase.from("accounting_trial_balance").select("account_id,currency,debit_total_minor,credit_total_minor,net_balance_minor").eq("organization_id", organizationId).limit(10000),
    baseJournalQuery(),
    supabase.from("accounting_source_postings").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("status", "pending_configuration"),
    supabase.from("accounting_source_postings").select("id,source_type,source_id,created_at").eq("organization_id", organizationId).eq("status", "pending_configuration").order("created_at", { ascending: true }).limit(10),
  ])) as [
    ListResult<Account>,
    ListResult<Mapping>,
    ListResult<Balance>,
    ListResult<Journal>,
    { count: number | null; error: QueryError },
    ListResult<PendingItem>,
  ];

  const loadError = accountsResult.error || mappingsResult.error || balancesResult.error || journalsResult.error || pendingCountResult.error || pendingListResult.error;
  const accountRows = accountsResult.data ?? [];
  const mappingRows = mappingsResult.data ?? [];
  const balanceRows = balancesResult.data ?? [];
  const journalRows = journalsResult.data ?? [];
  const pendingRows = pendingListResult.data ?? [];
  const pendingCount = pendingCountResult.count ?? 0;

  let ledgerLines: LedgerLine[] = [];
  let linesLoadFailed = false;
  if (journalRows.length > 0) {
    const linesResult = (await supabase
      .from("accounting_general_ledger")
      .select("journal_id,line_id,line_number,account_code,account_name,side,amount_minor,memo")
      .eq("organization_id", organizationId)
      .in("journal_id", journalRows.map((j) => j.id))
      .order("line_number", { ascending: true })
      .limit(6000)) as unknown as ListResult<LedgerLine>;
    if (linesResult.error) linesLoadFailed = true;
    else ledgerLines = linesResult.data ?? [];
  }

  const linesByJournal = new Map<string, LedgerLine[]>();
  for (const line of ledgerLines) {
    const list = linesByJournal.get(line.journal_id) ?? [];
    list.push(line);
    linesByJournal.set(line.journal_id, list);
  }

  const mappingByKey = new Map(mappingRows.map((m) => [m.mapping_key, m.account_id]));
  const currencies = Array.from(new Set(
    [organization.currency_code, filters.currency, ...balanceRows.map((row) => row.currency).filter((c): c is string => Boolean(c))],
  )).sort((a, b) => (a === organization.currency_code ? -1 : b === organization.currency_code ? 1 : a.localeCompare(b)));

  const movementAccountIds = new Set(balanceRows.filter((row) => (row.currency ?? filters.currency) === filters.currency).map((row) => row.account_id));
  const balanceAccounts = accountRows.filter((account) => movementAccountIds.has(account.id));
  const balanceView = buildTrialBalanceRows(balanceAccounts, balanceRows, filters.currency);
  const postableAccounts = accountRows.filter((account) => account.is_active && account.is_postable);
  const todayIso = dateInTimeZone(new Date(), organization.timezone);
  const noticeMessage = (() => {
    if (query.saved) return "Correspondance comptable enregistrée.";
    if (query.accountCreated) return "Compte personnalisé créé et imputable dans le plan de l’organisation.";
    if (query.posted) return "Écriture manuelle comptabilisée de façon équilibrée au grand livre.";
    if (query.reversed) return "Contre-passation enregistrée : l’écriture initiale est marquée comme contre-passée et une écriture inverse a été créée.";
    if (query.installed !== undefined) {
      return /^\d+$/.test(query.installed) && Number(query.installed) > 0
        ? `Plan de comptes SYSCOHADA complété : ${query.installed} nouveau(x) compte(s) ajouté(s), sans toucher aux comptes existants.`
        : "Le plan de comptes SYSCOHADA de base est déjà à jour.";
    }
    if (query.processed !== undefined) {
      return /^\d+$/.test(query.processed) && Number(query.processed) > 0
        ? `Traitement terminé : ${query.processed} pièce(s) en attente ont été comptabilisées.`
        : "Aucune pièce supplémentaire n’a pu être comptabilisée : complétez les correspondances encore manquantes ou vérifiez l’état des pièces sources.";
    }
    return null;
  })();

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="accounting" canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={canManage}>
      <main className="workspace-content accounting-page">
        <section className="workspace-intro accounting-intro">
          <p className="eyebrow">FINANCES / COMPTABILITÉ GÉNÉRALE</p>
          <h1>Comptabilité &amp; grand livre.</h1>
          <p>Partie double équilibrée, pièces commerciales traçables (factures, encaissements, avoirs et remboursements) et plan de comptes SYSCOHADA par organisation.</p>
          <div className="accounting-intro-actions">
            <Link href={`/app/${organizationId}/receivables`}>Voir les créances ↗</Link>
            <Link href={`/app/${organizationId}/expenses`}>Voir les dépenses ↗</Link>
          </div>
        </section>

        {noticeMessage && <p className="accounting-notice" role="status">{noticeMessage}</p>}
        {query.error && <p className="accounting-error" role="alert">{errorMessages[query.error] ?? errorMessages.invalid}</p>}

        {loadError ? (
          <section className="accounting-panel"><p className="accounting-error">Le module comptable n’est pas accessible. Vérifiez que les migrations de comptabilité sont appliquées et que votre rôle dispose des droits nécessaires.</p></section>
        ) : (
          <>
            <section className="accounting-metrics" aria-label="Indicateurs comptables">
              <article><span>COMPTES IMPUTABLES ACTIFS</span><strong>{postableAccounts.length}</strong><small>Plan de comptes de l’organisation</small></article>
              <article><span>PIÈCES AFFICHÉES</span><strong>{journalRows.length}</strong><small>Sur les 30 dernières du filtre courant</small></article>
              <article><span>ÉCRITURES EN ATTENTE</span><strong>{pendingCount}</strong><small>Total exact à comptabiliser après configuration</small></article>
              <article><span>ÉQUILIBRE · {filters.currency}</span><strong className={balanceView.totalDebit === balanceView.totalCredit ? "is-balanced" : "is-unbalanced"}>{balanceView.totalDebit === balanceView.totalCredit ? "Équilibré" : "À vérifier"}</strong><small>Débits {formatMinorAmount(balanceView.totalDebit, filters.currency)} · Crédits {formatMinorAmount(balanceView.totalCredit, filters.currency)}</small></article>
            </section>

            <section className="workspace-section accounting-panel" aria-labelledby="accounting-mapping-title">
              <div className="workspace-section-heading"><div><p className="eyebrow">PARAMÉTRAGE DES COMPTES</p><h2 id="accounting-mapping-title">Correspondance des comptes</h2></div><span>{canManage ? "Réservé aux responsables" : "Lecture seule"}</span></div>
              <p className="accounting-help">PACTORA ne devine jamais un compte de trésorerie, de taxe ou de chèque à votre place. Les pièces dont la correspondance manque restent en file d’attente sans écriture approximative. Les comptes de trésorerie pour chèques et autres modes doivent être des comptes actifs de classe 5 (type actif).</p>
              {canManage && (
                <form action={installSyscohadaChart} className="accounting-chart-install">
                  <input type="hidden" name="organizationId" value={organizationId} />
                  <input type="hidden" name="currency" value={filters.currency} />
                  <button type="submit">Installer / compléter le plan SYSCOHADA de base</button>
                  <small>Comptes principaux des classes 1 à 8, sans écraser vos comptes existants.</small>
                </form>
              )}

              {canManage && (
                <details className="accounting-disclosure">
                  <summary>Créer un compte personnalisé (subdivision SYSCOHADA)</summary>
                  <form action={createCustomAccountingAccount} className="accounting-create-form">
                    <input type="hidden" name="organizationId" value={organizationId} />
                    <input type="hidden" name="currency" value={filters.currency} />
                    <div className="accounting-field-grid">
                      <label className="accounting-field"><span>Code numérique (2 à 12 chiffres)</span><input type="text" name="accountCode" inputMode="numeric" pattern="[0-9]{2,12}" required placeholder="Ex. 571100" /></label>
                      <label className="accounting-field accounting-field-wide"><span>Intitulé du compte</span><input type="text" name="accountName" minLength={2} maxLength={160} required placeholder="Ex. Mobile Money Orange Money" /></label>
                      <label className="accounting-field"><span>Classe (1 à 8)</span><select name="accountClass" defaultValue="5">{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={String(n)}>{n}</option>)}</select></label>
                      <label className="accounting-field"><span>Nature du compte</span><select name="accountType" defaultValue="asset"><option value="asset">Actif</option><option value="liability">Passif</option><option value="equity">Capitaux propres</option><option value="income">Produit</option><option value="expense">Charge</option></select></label>
                      <label className="accounting-field"><span>Sens habituel du solde</span><select name="normalSide" defaultValue="debit"><option value="debit">Débiteur</option><option value="credit">Créditeur</option></select></label>
                    </div>
                    <button type="submit" className="accounting-button">Créer le compte</button>
                  </form>
                </details>
              )}

              <div className="accounting-mapping-grid">
                {ACCOUNTING_MAPPING_KEYS.map((key) => {
                  const selected = mappingByKey.get(key) ?? "";
                  const eligible = postableAccounts.filter((account) => (
                    isEligibleAccountingMappingAccount(key, account)
                  ));
                  return (
                    <form action={saveAccountingMapping} className="accounting-mapping-card" key={key}>
                      <input type="hidden" name="organizationId" value={organizationId} />
                      <input type="hidden" name="mappingKey" value={key} />
                      <input type="hidden" name="currency" value={filters.currency} />
                      <label htmlFor={`mapping-${key}`}>{mappingLabels[key]}</label>
                      <select id={`mapping-${key}`} name="accountId" defaultValue={selected} required disabled={!canManage}>
                        <option value="">Choisir un compte…</option>
                        {eligible.map((a) => <option key={a.id} value={a.id}>{a.account_code} — {a.account_name}</option>)}
                      </select>
                      {canManage && <button type="submit" disabled={eligible.length === 0}>Enregistrer</button>}
                      {selected ? <small className="accounting-configured">Compte configuré</small> : <small className="accounting-missing">Configuration manquante</small>}
                    </form>
                  );
                })}
              </div>

              {pendingCount > 0 && (
                <div className="accounting-pending-box">
                  <div className="accounting-pending-heading">
                    <div>
                      <strong>{pendingCount} pièce(s) en attente de configuration</strong>
                      <p className="accounting-help">Les plus anciennes sont listées ci-dessous. Une pièce reste en attente tant qu’une correspondance obligatoire manque.</p>
                    </div>
                    {canManage && (
                      <form action={processPendingAccounting}>
                        <input type="hidden" name="organizationId" value={organizationId} />
                        <input type="hidden" name="currency" value={filters.currency} />
                        <button type="submit" className="accounting-button">Traiter jusqu’à 200 pièces en attente</button>
                      </form>
                    )}
                  </div>
                  <ul className="accounting-pending-list">
                    {pendingRows.map((item) => (
                      <li key={item.id}>
                        <span><strong>{sourceLabels[item.source_type] ?? item.source_type}</strong> · déposée en file le {item.created_at.slice(0, 10)}</span>
                        <small>{statusLabels.pending_configuration}</small>
                        <Link href={item.source_type === "sales_invoice" || item.source_type === "sales_credit_note"
                            ? `/app/${organizationId}/documents/${item.source_id}`
                            : item.source_type === "supplier_credit_note" || item.source_type === "supplier_refund" || item.source_type === "supplier_expense" || item.source_type === "expense_payment"
                              ? `/app/${organizationId}/procurement`
                              : `/app/${organizationId}/receivables`}>
                          {item.source_type === "sales_invoice" || item.source_type === "sales_credit_note" ? "Ouvrir la pièce ↗" : item.source_type === "supplier_credit_note" || item.source_type === "supplier_refund" || item.source_type === "supplier_expense" || item.source_type === "expense_payment" ? "Ouvrir les achats ↗" : "Voir les créances ↗"}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {canManage && (
              <section className="workspace-section accounting-panel" aria-labelledby="accounting-manual-title">
                <div className="workspace-section-heading"><div><p className="eyebrow">SAISIE DIRECTE AU GRAND LIVRE</p><h2 id="accounting-manual-title">Écriture comptable manuelle</h2></div><span>Équilibre débit = crédit exigé</span></div>
                <ManualJournalForm organizationId={organizationId} currency={filters.currency} accounts={postableAccounts.map((a) => ({ id: a.id, account_code: a.account_code, account_name: a.account_name }))} idempotencyKey={randomUUID()} today={todayIso} />
              </section>
            )}

            <section className="workspace-section accounting-panel" aria-labelledby="accounting-balance-title">
              <div className="workspace-section-heading"><div><p className="eyebrow">BALANCE GÉNÉRALE PAR DEVISE</p><h2 id="accounting-balance-title">Soldes par compte · {filters.currency}</h2></div><span>Aucune conversion de change implicite</span></div>
              <p className="accounting-help">Chaque ligne provient uniquement d’écritures libellées dans {filters.currency}. Les soldes sont présentés dans le sens habituel du compte (débiteur ou créditeur selon sa nature).</p>
              <div className="accounting-filter-bar" role="group" aria-label="Devise de la balance">
                {currencies.map((code) => (
                  <Link key={code} href={accountingHref({ currency: code, ...(filters.status !== "all" ? { status: filters.status } : {}) })} className={`accounting-chip${filters.currency === code ? " is-active" : ""}`} aria-current={filters.currency === code ? "true" : undefined}>{code}</Link>
                ))}
              </div>
              {balanceView.rows.length > 0 ? (
                <div className="accounting-table-wrap" role="region" aria-label={`Balance des comptes en ${filters.currency}`} tabIndex={0}>
                  <table className="accounting-table">
                    <thead><tr><th>Compte</th><th>Intitulé</th><th>Débit ({filters.currency})</th><th>Crédit ({filters.currency})</th><th>Solde sens normal ({filters.currency})</th></tr></thead>
                    <tbody>
                      {balanceView.rows.map((row) => (
                        <tr key={row.account_id}><td>{row.account_code}</td><td>{row.account_name}</td><td>{formatMinorAmount(row.debit_total_minor, row.currency)}</td><td>{formatMinorAmount(row.credit_total_minor, row.currency)}</td><td>{formatMinorAmount(row.net_balance_minor, row.currency)}</td></tr>
                      ))}
                    </tbody>
                    <tfoot><tr><th colSpan={2}>Totaux en {filters.currency}</th><th>{formatMinorAmount(balanceView.totalDebit, filters.currency)}</th><th>{formatMinorAmount(balanceView.totalCredit, filters.currency)}</th><th>{formatMinorAmount(balanceView.totalDebit - balanceView.totalCredit, filters.currency)}</th></tr></tfoot>
                  </table>
                </div>
              ) : <p className="accounting-empty">Aucune écriture comptabilisée en {filters.currency}. Le plan comptable peut être installé avant les premières écritures.</p>}
            </section>

            <section className="workspace-section accounting-panel" aria-labelledby="accounting-journal-title">
              <div className="workspace-section-heading"><div><p className="eyebrow">JOURNAL GÉNÉRAL</p><h2 id="accounting-journal-title">Pièces et lignes comptables</h2></div><span>{journalRows.length} pièce(s) affichée(s)</span></div>
              <div className="accounting-filter-bar" role="group" aria-label="Filtrer les pièces par état">
                {([["all", "Toutes"], ["posted", "Comptabilisées"], ["reversed", "Contre-passées"]] as const).map(([value, label]) => (
                  <Link key={value} href={accountingHref({ currency: filters.currency, ...(value !== "all" ? { status: value } : {}) })} className={`accounting-chip${filters.status === value ? " is-active" : ""}`} aria-current={filters.status === value ? "true" : undefined}>{label}</Link>
                ))}
              </div>
              {linesLoadFailed && <p className="accounting-error">Le détail des lignes n’a pas pu être chargé pour ce lot ; les en-têtes de pièces restent consultables.</p>}
              {journalRows.length > 0 ? (
                <div className="accounting-journal-list">
                  {journalRows.map((j) => {
                    const lines = linesByJournal.get(j.id) ?? [];
                    const debitSum = lines.filter((l) => l.side === "debit").reduce((sum, l) => sum + BigInt(String(l.amount_minor)), 0n);
                    const original = j.reversal_of ? journalRows.find((row) => row.id === j.reversal_of) : undefined;
                    const reversal = j.status === "reversed" ? journalRows.find((row) => row.reversal_of === j.id) : undefined;
                    return (
                      <article className="accounting-journal-card" key={j.id}>
                        <div className="accounting-journal-card-head">
                          <div>
                            <div className="accounting-journal-title-row"><strong>Pièce #{j.journal_number}</strong><span className={`accounting-badge status-${j.status}`}>{statusLabels[j.status] ?? j.status}</span></div>
                            <p>{j.description}</p>
                            <span>{j.entry_date} · {j.currency} · {sourceLabels[j.source_type ?? ""] ?? (j.source_type ?? "Écriture manuelle")}{j.reversal_of ? ` · Contre-passation de ${original ? `la pièce #${original.journal_number}` : "la pièce liée"}` : ""}{j.status === "reversed" && reversal ? ` · Contre-passée par #${reversal.journal_number}` : ""}</span>
                          </div>
                          <strong className="accounting-journal-amount">{formatMinorAmount(debitSum, j.currency)}</strong>
                        </div>
                        <details className="accounting-disclosure accounting-lines-details">
                          <summary>Consulter les lignes ({lines.length})</summary>
                          {lines.length > 0 ? (
                            <div className="accounting-table-wrap" role="region" aria-label={`Lignes de la pièce comptable ${j.journal_number}`} tabIndex={0}>
                              <table className="accounting-table">
                                <thead><tr><th>Compte</th><th>Intitulé / note</th><th>Débit</th><th>Crédit</th></tr></thead>
                                <tbody>
                                  {lines.map((line) => (
                                    <tr key={line.line_id}><td>{line.account_code}</td><td>{line.account_name}{line.memo ? ` · ${line.memo}` : ""}</td><td>{line.side === "debit" ? formatMinorAmount(line.amount_minor, j.currency) : "—"}</td><td>{line.side === "credit" ? formatMinorAmount(line.amount_minor, j.currency) : "—"}</td></tr>
                                  ))}
                                </tbody>
                                <tfoot><tr><th colSpan={2}>Totaux de la pièce</th><th>{formatMinorAmount(debitSum, j.currency)}</th><th>{formatMinorAmount(debitSum, j.currency)}</th></tr></tfoot>
                              </table>
                            </div>
                          ) : <p className="accounting-empty">Aucune ligne chargée.</p>}
                        </details>
                        {canManage && j.status === "posted" && (
                          <details className="accounting-disclosure accounting-reverse-details">
                            <summary>Contre-passer cette pièce</summary>
                            <form action={reverseAccountingJournalEntry} className="accounting-reverse-form">
                              <input type="hidden" name="organizationId" value={organizationId} />
                              <input type="hidden" name="journalId" value={j.id} />
                              <input type="hidden" name="currency" value={filters.currency} />
                              <label className="accounting-field"><span>Date de contre-passation</span><input type="date" name="entryDate" defaultValue={todayIso} required /></label>
                              <label className="accounting-field accounting-field-wide"><span>Motif obligatoire</span><input type="text" name="reason" minLength={3} maxLength={500} required placeholder="Motif traçable dans l’audit (3 à 500 caractères)" /></label>
                              <button type="submit" className="accounting-button">Confirmer la contre-passation</button>
                            </form>
                            <p className="accounting-help">La pièce initiale n’est jamais effacée : elle passe à « Contre-passée » et une écriture inverse immuable est ajoutée. Pour une facture commerciale erronée, privilégiez un avoir lié.</p>
                          </details>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : <p className="accounting-empty">Aucune pièce dans ce filtre. Les écritures apparaîtront après comptabilisation de factures, encaissements, avoirs, remboursements ou saisie manuelle.</p>}
            </section>
            <p className="accounting-footnote">Les pièces comptabilisées sont immuables ; toute correction passe par une contre-passation ou une pièce rectificative traçable. Une facture déjà comptabilisée au grand livre ne peut plus être annulée directement (statut void) : la correction passe par un avoir et, si nécessaire, un remboursement. Les montants de devises différentes ne sont jamais additionnés dans une même balance.</p>
          </>
        )}
      </main>
    </WorkspaceShell>
  );
}
