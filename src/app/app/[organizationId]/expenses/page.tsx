import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { summarizeExpenseRegisterByCurrency } from "@/lib/expense-summary";
import { ExpenseApprovalForm, ExpenseCreateForm, ExpensePaymentForm } from "../expense-forms";

export const dynamic = "force-dynamic";
const labels: Record<string,string> = { rent:"Loyer",utilities:"Eau et électricité",payroll:"Personnel",transport:"Transport",supplies:"Fournitures",equipment:"Équipements",marketing:"Marketing",telecom:"Télécommunications",taxes:"Impôts et taxes",insurance:"Assurances",maintenance:"Maintenance",professional_services:"Services professionnels",other:"Autres" };
const statusLabels: Record<string,string> = { draft:"Brouillon",approved:"Approuvée",partially_paid:"Partiellement payée",paid:"Soldée",void:"Annulée" };
const methodLabels: Record<string,string> = { cash:"Espèces",bank_transfer:"Virement",mobile_money:"Mobile money",card:"Carte",cheque:"Chèque",other:"Autre" };

export default async function ExpensesPage({params}:{params:Promise<{organizationId:string}>}) {
  const {organizationId}=await params;
  let supabase; try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
  const {data:auth}=await supabase.auth.getUser(); if(!auth.user)redirect("/auth/sign-in");
  const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
  if(membership?.status!=="active")notFound();
  const canEdit=membership.role!=="viewer";
  const canManage=["owner","admin","manager"].includes(membership.role);
  const {data:organization,error:orgError}=await supabase.from("organizations").select("id,name,currency_code,timezone").eq("id",organizationId).maybeSingle();
  if(orgError||!organization)notFound();
  const [{data:expenses,error:expensesError},{data:suppliers,error:suppliersError},{data:cashAccounts,error:cashAccountsError}]=await Promise.all([
    supabase.from("expenses").select("id,expense_number,category,description,status,issue_date,due_date,currency,subtotal_minor,tax_minor,total_minor,notes,supplier_contact_id,created_at").eq("organization_id",organizationId).is("archived_at",null).order("issue_date",{ascending:false}).limit(100),
    supabase.from("business_contacts").select("id,display_name").eq("organization_id",organizationId).in("kind",["supplier","both"]).is("archived_at",null).order("display_name"),
    supabase.from("cash_accounts").select("id,name,currency,status").eq("organization_id",organizationId).eq("status","active").eq("currency",organization.currency_code).order("name"),
  ]);
  const expenseIds=(expenses??[]).map(expense=>expense.id);
  const [{data:lines,error:linesError},{data:payments,error:paymentsError},{data:creditAllocations,error:creditAllocationsError}]=expenseIds.length
    ? await Promise.all([
      supabase.from("expense_lines").select("id,expense_id,position,description,quantity,unit_price_minor,tax_rate,line_subtotal_minor,line_tax_minor,line_total_minor").eq("organization_id",organizationId).in("expense_id",expenseIds).order("position"),
      supabase.from("expense_payments").select("id,expense_id,amount_minor,currency,payment_date,method,reference").eq("organization_id",organizationId).in("expense_id",expenseIds).order("payment_date",{ascending:false}),
      supabase.from("supplier_credit_note_allocations").select("id,expense_id,amount_minor,currency").eq("organization_id",organizationId).in("expense_id",expenseIds),
    ])
    : [{data:[],error:null},{data:[],error:null},{data:[],error:null}];
  const registerError=expensesError??suppliersError??linesError??paymentsError??creditAllocationsError;
  const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const today=(todayParts.find(p=>p.type==="year")?.value??"")+"-"+(todayParts.find(p=>p.type==="month")?.value??"")+"-"+(todayParts.find(p=>p.type==="day")?.value??"");
  const supplierMap=new Map((suppliers??[]).map(s=>[s.id,s.display_name]));
  const linesByExpense=new Map<string,NonNullable<typeof lines>>();
  for(const line of lines??[])linesByExpense.set(line.expense_id,[...(linesByExpense.get(line.expense_id)??[]),line]);
  const paymentsByExpense=new Map<string,NonNullable<typeof payments>>();
  for(const payment of payments??[])paymentsByExpense.set(payment.expense_id,[...(paymentsByExpense.get(payment.expense_id)??[]),payment]);
  const summaries=summarizeExpenseRegisterByCurrency(expenses??[],payments??[],creditAllocations??[]);

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="expenses" canViewAudit={["owner","admin"].includes(membership.role)} canManageTeam={["owner","admin"].includes(membership.role)} canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content expense-page">
      <section className="workspace-intro"><p className="eyebrow">PILOTAGE FINANCIER / DÉCAISSEMENTS</p><h1>Registre des dépenses.</h1><p>Centralisez les charges, contrôlez les approbations et suivez les sorties de trésorerie.</p></section>
      <section className="expense-currency-summaries" aria-label="Synthèse des dépenses par devise">
        {summaries.length ? summaries.map(summary=><article className="expense-currency-summary" key={summary.currency}>
          <div className="expense-currency-heading"><small>DEVISE</small><strong>{summary.currency}</strong></div>
          <div><small>DÉPENSES ENREGISTRÉES</small><strong>{formatMinorAmount(summary.recordedMinor,summary.currency)}</strong><span>Hors dépenses annulées</span></div>
          <div><small>DÉCAISSEMENTS</small><strong>{formatMinorAmount(summary.paidCashMinor,summary.currency)}</strong><span>Sorties de trésorerie réelles</span></div>
          <div><small>AVOIRS IMPUTÉS</small><strong>{formatMinorAmount(summary.creditedMinor,summary.currency)}</strong><span>Règlements sans mouvement de trésorerie</span></div>
          <div><small>ENGAGEMENT RESTANT</small><strong>{formatMinorAmount(summary.outstandingMinor,summary.currency)}</strong><span>Sur les dépenses approuvées</span></div>
        </article>) : <div className="expense-summary-empty">Aucun montant à synthétiser.</div>}
      </section>
      {canEdit&&<section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">NOUVELLE OPÉRATION</p><h2>Enregistrer une dépense</h2></div><span>Devise : {organization.currency_code}</span></div><div className="workspace-create"><ExpenseCreateForm organizationId={organizationId} currency={organization.currency_code} today={today} suppliers={suppliers??[]}/></div></section>}
      <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">REGISTRE OPÉRATIONNEL</p><h2>Dépenses et règlements</h2></div><span>{expenses?.length??0} affichée(s)</span></div>
        {registerError?<p className="auth-error">Impossible de charger complètement le registre. Aucune synthèse partielle n’est affichée ; vérifiez les droits et les migrations de dépenses.</p>:expenses?.length?<div className="expense-list">{expenses.map(expense=>{
          const expenseLines=linesByExpense.get(expense.id)??[];
          const expensePayments=paymentsByExpense.get(expense.id)??[];
          const paidAmount=expensePayments.reduce((sum,p)=>sum+BigInt(String(p.amount_minor)),0n);
          const creditedAmount=(creditAllocations??[]).filter(a=>a.expense_id===expense.id).reduce((sum,a)=>sum+BigInt(String(a.amount_minor)),0n);
          const balance=BigInt(String(expense.total_minor))-paidAmount-creditedAmount;
          return <article className="expense-card" key={expense.id}>
            <div className="expense-card-head"><div><small>{expense.expense_number} · {expense.issue_date}</small><h3><Link href={"/app/"+organizationId+"/expenses/"+expense.id}>{expense.description}</Link></h3><p>{labels[expense.category]??expense.category}{expense.supplier_contact_id?" · "+(supplierMap.get(expense.supplier_contact_id)??"Fournisseur"):" · Sans fournisseur"}</p></div><span className={"expense-status expense-status-"+expense.status}>{statusLabels[expense.status]??expense.status}</span></div>
            <div className="expense-amounts"><div><small>TOTAL TTC</small><strong>{formatMinorAmount(expense.total_minor,expense.currency)}</strong></div><div><small>DÉCAISSÉ</small><strong>{formatMinorAmount(paidAmount,expense.currency)}</strong></div><div><small>AVOIRS IMPUTÉS</small><strong>{formatMinorAmount(creditedAmount,expense.currency)}</strong></div><div><small>RESTE À RÉGLER</small><strong>{formatMinorAmount(balance,expense.currency)}</strong></div></div>
            <details className="expense-details"><summary>Aperçu des lignes et du journal ({expenseLines.length} ligne(s), {expensePayments.length} paiement(s))</summary>
              {expenseLines.length>0&&<div className="expense-table-wrap"><table className="expense-table"><thead><tr><th>Désignation</th><th>Qté</th><th>Prix unitaire</th><th>Taxe</th><th>Total</th></tr></thead><tbody>{expenseLines.map(line=><tr key={line.id}><td>{line.description}</td><td>{line.quantity}</td><td>{formatMinorAmount(line.unit_price_minor,expense.currency)}</td><td>{line.tax_rate}%</td><td>{formatMinorAmount(line.line_total_minor,expense.currency)}</td></tr>)}</tbody></table></div>}
              {expensePayments.length>0?<ul className="expense-payment-list">{expensePayments.map(p=><li key={p.id}><span>{p.payment_date} · {methodLabels[p.method]??p.method}{p.reference?" · "+p.reference:""}</span><strong>{formatMinorAmount(p.amount_minor,p.currency)}</strong></li>)}</ul>:<p className="expense-muted">Aucun décaissement enregistré.</p>}
            </details>
            <Link className="expense-open-detail" href={"/app/"+organizationId+"/expenses/"+expense.id}>Ouvrir la fiche complète ↗</Link>
            {canManage&&expense.status==="draft"&&<ExpenseApprovalForm organizationId={organizationId} expenseId={expense.id}/>}
            {canManage&&["approved","partially_paid"].includes(expense.status)&&balance>0n&&(cashAccountsError?<p className="auth-error">Impossible de charger les comptes de trésorerie. Aucun décaissement n’est proposé.</p>:<ExpensePaymentForm organizationId={organizationId} expenseId={expense.id} currency={expense.currency} today={today} accounts={cashAccounts??[]}/>) }
          </article>;
        })}</div>:<div className="workspace-empty"><h3>Aucune dépense enregistrée.</h3><p>Créez un brouillon, puis faites-le approuver par un responsable avant d&apos;enregistrer les décaissements.</p></div>}
      </section>
      <p className="expense-footnote">Les brouillons ne constituent pas des engagements approuvés. Les paiements sont enregistrés dans un journal append-only et ne peuvent pas être supprimés depuis l&apos;interface. Le suivi affiché porte sur les 100 dernières dépenses.</p>
      <div className="expense-back-link"><Link href={"/app/"+organizationId+"/budgets"}>Consulter les budgets ↗</Link></div>
    </main>
  </WorkspaceShell>;
}
