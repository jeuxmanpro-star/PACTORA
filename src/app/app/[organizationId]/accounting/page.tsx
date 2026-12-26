import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { installSyscohadaChart, processPendingAccounting, saveAccountingMapping } from "./actions";
import "./accounting.css";

export const dynamic = "force-dynamic";

const mappingLabels: Record<string,string> = {
  customer_receivable: "Créances clients · 41",
  sales_revenue: "Ventes · 70",
  output_tax: "Taxes collectées · 44",
  cash: "Espèces · 57",
  bank: "Banque · 52",
  mobile_money: "Monnaie électronique · 55",
  card_clearing: "Compensation cartes",
};
const statusLabels: Record<string,string> = { posted: "Comptabilisée", pending_configuration: "Configuration requise" };
const sourceLabels: Record<string,string> = { sales_invoice: "Facture client", sales_payment: "Encaissement client" };

type Account = { id:string; account_code:string; account_name:string; account_class:number; account_type:string; is_active:boolean; is_postable:boolean };
type Mapping = { mapping_key:string; account_id:string };
type Balance = { account_id:string; account_code:string; account_name:string; account_class:number; debit_total_minor:string|number; credit_total_minor:string|number; net_balance_minor:string|number };
type Journal = { id:string; journal_number:number|string; entry_date:string; description:string; currency:string; status:string; source_type:string|null; posted_at:string|null };
type Posting = { id:string; source_type:string; source_id:string; status:string; created_at:string };
type AccountingQuery = PromiseLike<unknown> & { eq(column:string,value:string):AccountingQuery; order(column:string,options?:{ascending?:boolean}):AccountingQuery; in(column:string,values:string[]):AccountingQuery; limit(count:number):AccountingQuery };

export default async function AccountingPage({params,searchParams}:{params:Promise<{organizationId:string}>;searchParams:Promise<{saved?:string;processed?:string;installed?:string;error?:string}>}) {
  const {organizationId}=await params;
  const query=await searchParams;
  let supabase; try { supabase=await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const {data:auth}=await supabase.auth.getUser();
  if(!auth.user) redirect("/auth/sign-in");
  const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
  if(membership?.status!=="active") notFound();
  const canManage=["owner","admin","manager"].includes(membership.role);
  const {data:organization,error:orgError}=await supabase.from("organizations").select("id,name,currency_code").eq("id",organizationId).maybeSingle();
  if(orgError||!organization) notFound();

  const db=supabase as unknown as { from(table:string):{ select(columns:string):AccountingQuery } };
  const read=<T,>(query:AccountingQuery)=>query as unknown as Promise<{data:T[]|null;error:{message:string}|null}>;
  const [{data:accounts,error:accountsError},{data:mappings,error:mappingsError},{data:balances,error:balancesError},{data:journals,error:journalsError},{data:postings,error:postingsError}] = await Promise.all([
    read<Account>(db.from("accounting_accounts").select("id,account_code,account_name,account_class,account_type,is_active,is_postable").eq("organization_id",organizationId).order("account_code")),
    read<Mapping>(db.from("accounting_account_mappings").select("mapping_key,account_id").eq("organization_id",organizationId)),
    read<Balance>(db.from("accounting_trial_balance").select("account_id,account_code,account_name,account_class,debit_total_minor,credit_total_minor,net_balance_minor").eq("organization_id",organizationId).order("account_code")),
    read<Journal>(db.from("accounting_journals").select("id,journal_number,entry_date,description,currency,status,source_type,posted_at").eq("organization_id",organizationId).in("status",["posted","reversed"]).order("entry_date",{ascending:false}).order("journal_number",{ascending:false}).limit(30)),
    read<Posting>(db.from("accounting_source_postings").select("id,source_type,source_id,status,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(100)),
  ]);
  const loadError=accountsError||mappingsError||balancesError||journalsError||postingsError;
  const accountRows=(accounts??[]) as Account[];
  const mappingRows=(mappings??[]) as Mapping[];
  const balanceRows=(balances??[]) as Balance[];
  const journalRows=(journals??[]) as Journal[];
  const postingRows=(postings??[]) as Posting[];
  const mappingByKey=new Map(mappingRows.map(m=>[m.mapping_key,m.account_id]));
  const pending=postingRows.filter(p=>p.status==="pending_configuration");
  const totalDebit=balanceRows.reduce((sum,row)=>sum+BigInt(String(row.debit_total_minor??0)),0n);
  const totalCredit=balanceRows.reduce((sum,row)=>sum+BigInt(String(row.credit_total_minor??0)),0n);
  const fmt=(value:string|number|bigint,currency=organization.currency_code)=>formatMinorAmount(String(value),currency);
  const mappingOrder=["customer_receivable","sales_revenue","output_tax","cash","bank","mobile_money","card_clearing"];

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="accounting" canViewAudit={["owner","admin"].includes(membership.role)} canManageTeam={["owner","admin"].includes(membership.role)} canManageFinance={canManage}>
    <main className="workspace-content accounting-page">
      <section className="workspace-intro accounting-intro">
        <p className="eyebrow">FINANCES / COMPTABILITÉ GÉNÉRALE</p>
        <h1>Comptabilité & grand livre.</h1>
        <p>Un journal équilibré, des pièces commerciales traçables et un plan de comptes SYSCOHADA configurable par organisation.</p>
        <div className="accounting-intro-actions"><Link href={`/app/${organizationId}/receivables`}>Voir les créances ↗</Link><Link href={`/app/${organizationId}/expenses`}>Voir les dépenses ↗</Link></div>
      </section>

      {query.saved&&<p className="accounting-notice">Correspondance comptable enregistrée.</p>}
      {query.processed&&<p className="accounting-notice">Traitement des écritures en attente terminé. Actualisez les indicateurs ci-dessous.</p>}{query.installed&&<p className="accounting-notice">Le plan de comptes SYSCOHADA de base a été installé ou complété.</p>}
      {query.error&&<p className="accounting-error">{query.error==="mapping"?"La correspondance n’a pas été enregistrée. Vérifiez le compte choisi et vos droits.":query.error==="process"?"Le traitement des écritures en attente a échoué. Vérifiez les comptes configurés.":query.error==="chart"?"Le plan de comptes n’a pas pu être installé. Vérifiez vos droits.":"Les données envoyées sont invalides."}</p>}

      {loadError?<section className="accounting-panel"><p className="accounting-error">Le module comptable n’est pas encore accessible. Vérifiez que les migrations de comptabilité sont appliquées et que votre rôle dispose des droits nécessaires.</p></section>:<>
        <section className="accounting-metrics" aria-label="Indicateurs comptables">
          <article><span>COMPTES ACTIFS</span><strong>{accountRows.filter(a=>a.is_active).length}</strong><small>Plan de comptes de l’organisation</small></article>
          <article><span>JOURNAUX COMPTABILISÉS</span><strong>{journalRows.length}</strong><small>30 dernières pièces affichées</small></article>
          <article><span>ÉCRITURES EN ATTENTE</span><strong>{pending.length}</strong><small>À traiter après configuration</small></article>
          <article><span>ÉQUILIBRE DU GRAND LIVRE</span><strong className={totalDebit===totalCredit?"is-balanced":"is-unbalanced"}>{totalDebit===totalCredit?"Équilibré":"À vérifier"}</strong><small>Débits {fmt(totalDebit)} · Crédits {fmt(totalCredit)}</small></article>
        </section>

        <section className="workspace-section accounting-panel">
          <div className="workspace-section-heading"><div><p className="eyebrow">PARAMÉTRAGE INITIAL</p><h2>Correspondance des comptes</h2></div><span>Réservé aux responsables</span></div>
          <p className="accounting-help">Associez chaque opération au compte de votre plan. PACTORA ne choisit jamais un compte de trésorerie ou de taxe à votre place. Les factures et encaissements sans correspondance restent en attente, sans écriture approximative.</p>
          {canManage&&<form action={installSyscohadaChart} className="accounting-chart-install"><input type="hidden" name="organizationId" value={organizationId}/><button type="submit">Installer / compléter le plan SYSCOHADA de base</button><small>Comptes principaux des classes 1 à 8. Les subdivisions détaillées restent personnalisables.</small></form>}
          <div className="accounting-mapping-grid">
            {mappingOrder.map(key=>{
              const selected=mappingByKey.get(key)??"";
              const eligible=accountRows.filter(a=>a.is_active&&a.is_postable&&(
                key==="customer_receivable"?a.account_class===4&&a.account_type==="asset":
                key==="sales_revenue"?a.account_class===7&&a.account_type==="income":
                key==="output_tax"?a.account_class===4&&a.account_type==="liability":
                a.account_class===5&&a.account_type==="asset"
              ));
              return <form action={saveAccountingMapping} className="accounting-mapping-card" key={key}>
                <input type="hidden" name="organizationId" value={organizationId}/>
                <input type="hidden" name="mappingKey" value={key}/>
                <label htmlFor={`mapping-${key}`}>{mappingLabels[key]}</label>
                <select id={`mapping-${key}`} name="accountId" defaultValue={selected} required disabled={!canManage}>
                  <option value="">Choisir un compte…</option>
                  {eligible.map(a=><option key={a.id} value={a.id}>{a.account_code} — {a.account_name}</option>)}
                </select>
                <button type="submit" disabled={!canManage||eligible.length===0}>Enregistrer</button>
                {selected?<small className="accounting-configured">Compte configuré</small>:<small className="accounting-missing">Configuration manquante</small>}
              </form>;
            })}
          </div>
          {canManage&&pending.length>0&&<form action={processPendingAccounting} className="accounting-process-form"><input type="hidden" name="organizationId" value={organizationId}/><span>{pending.length} pièce(s) en attente de configuration.</span><button type="submit">Traiter les écritures en attente</button></form>}
        </section>

        <section className="workspace-section accounting-panel">
          <div className="workspace-section-heading"><div><p className="eyebrow">BALANCE GÉNÉRALE</p><h2>Soldes par compte</h2></div><span>{balanceRows.length} compte(s)</span></div>
          {balanceRows.length?<div className="accounting-table-wrap"><table className="accounting-table"><thead><tr><th>Compte</th><th>Intitulé</th><th>Débit</th><th>Crédit</th><th>Solde net normal</th></tr></thead><tbody>{balanceRows.map(row=><tr key={row.account_id}><td>{row.account_code}</td><td>{row.account_name}</td><td>{fmt(row.debit_total_minor)}</td><td>{fmt(row.credit_total_minor)}</td><td>{fmt(row.net_balance_minor)}</td></tr>)}</tbody><tfoot><tr><th colSpan={2}>Totaux</th><th>{fmt(totalDebit)}</th><th>{fmt(totalCredit)}</th><th>{fmt(totalDebit-totalCredit)}</th></tr></tfoot></table></div>:<p className="accounting-empty">Aucune écriture comptabilisée pour le moment. Configurez les comptes puis émettez une facture.</p>}
        </section>

        <section className="workspace-section accounting-panel">
          <div className="workspace-section-heading"><div><p className="eyebrow">JOURNAL GÉNÉRAL</p><h2>Dernières écritures</h2></div><span>{journalRows.length} pièce(s)</span></div>
          {journalRows.length?<div className="accounting-journal-list">{journalRows.map(j=><article key={j.id}><div><strong>Journal #{j.journal_number}</strong><span>{j.entry_date} · {j.currency} · {j.source_type??"Écriture manuelle"}</span></div><p>{j.description}</p><small>{j.status==="reversed"?"Contre-passée":"Comptabilisée"}</small></article>)}</div>:<p className="accounting-empty">Le journal général est vide. Les écritures apparaîtront après émission des factures et enregistrement des paiements.</p>}
        </section>
        <p className="accounting-footnote">Les pièces comptabilisées sont immuables. Une correction passe par une contre-passation traçable. Les paiements non affectés à une méthode configurée restent en attente et ne sont pas injectés arbitrairement dans le grand livre.</p>
      </>}
    </main>
  </WorkspaceShell>;
}
