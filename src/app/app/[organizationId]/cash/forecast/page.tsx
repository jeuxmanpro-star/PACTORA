import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { CashForecast } from "./cash-forecast";
import "./forecast.css";

export const dynamic = "force-dynamic";
type Row = { id:string; due_date:string|null; issue_date:string; total_minor:number|string; currency:string; status:string; document_number?:string; expense_number?:string; description?:string; document_type?:string };
type Payment = { sales_document_id:string; amount_minor:number|string };
type Refund = { sales_document_id:string; amount_minor:number|string };
type AmountRow = { [key:string]: string | number | undefined; amount_minor?: number | string; total_minor?: number | string };
type AccountBalance = { balance_minor:number|string; currency:string; status:string };

export default async function CashForecastPage({params}:{params:Promise<{organizationId:string}>}) {
 const {organizationId}=await params;
 let supabase; try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await supabase.auth.getUser(); if(!auth.user)redirect("/auth/sign-in");
 const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role))notFound();
 const {data:org,error:orgError}=await supabase.from("organizations").select("id,name,currency_code,timezone").eq("id",organizationId).maybeSingle();
 if(orgError||!org)notFound();
 const [{data:invoices,error:invoiceError},{data:expenses,error:expenseError},{data:balances,error:balanceError}] = await Promise.all([
  supabase.from("sales_documents").select("id,document_number,document_type,status,issue_date,due_date,total_minor,currency").eq("organization_id",organizationId).eq("document_type","invoice").in("status",["sent","accepted","partially_paid","overdue"]).limit(5000),
  supabase.from("expenses").select("id,expense_number,description,status,issue_date,due_date,total_minor,currency").eq("organization_id",organizationId).in("status",["approved","partially_paid"]).is("archived_at",null).limit(5000),
  supabase.from("cash_account_balances").select("balance_minor,currency,status").eq("organization_id",organizationId),
 ]);
 const error=invoiceError||expenseError||balanceError;
 const defaultCurrency=org.currency_code;
 const invoiceRows=(invoices??[]) as Row[]; const expenseRows=(expenses??[]) as Row[];
 const invoiceIds=invoiceRows.map(x=>x.id); const expenseIds=expenseRows.map(x=>x.id);
 const [{data:payments,error:paymentsError},{data:refunds,error:refundsError},{data:credits,error:creditsError},{data:expensePayments,error:expensePaymentsError}]=await Promise.all([
  invoiceIds.length?supabase.from("sales_payments").select("sales_document_id,amount_minor").eq("organization_id",organizationId).in("sales_document_id",invoiceIds):Promise.resolve({data:[],error:null}),
  invoiceIds.length?supabase.from("sales_refunds").select("sales_document_id,amount_minor").eq("organization_id",organizationId).in("sales_document_id",invoiceIds):Promise.resolve({data:[],error:null}),
  invoiceIds.length?supabase.from("sales_documents").select("credited_invoice_id,total_minor,status").eq("organization_id",organizationId).eq("document_type","credit_note").eq("status","sent").in("credited_invoice_id",invoiceIds):Promise.resolve({data:[],error:null}),
  expenseIds.length?supabase.from("expense_payments").select("expense_id,amount_minor").eq("organization_id",organizationId).in("expense_id",expenseIds):Promise.resolve({data:[],error:null}),
 ]);
 const dataError=error||paymentsError||refundsError||creditsError||expensePaymentsError;
 const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:org.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const today=`${todayParts.find(x=>x.type==="year")?.value}-${todayParts.find(x=>x.type==="month")?.value}-${todayParts.find(x=>x.type==="day")?.value}`;
 const sumBy=(rows:AmountRow[],key:string)=>{const m=new Map<string,bigint>();for(const r of rows)m.set(String(r[key]??""),(m.get(String(r[key]??""))??0n)+BigInt(String(r.amount_minor??r.total_minor??0)));return m;};
 const paid=sumBy(payments??[],"sales_document_id"), refunded=sumBy(refunds??[],"sales_document_id"), credited=sumBy(credits??[],"credited_invoice_id"), expensePaid=sumBy(expensePayments??[],"expense_id");
 const inflows=invoiceRows.map(d=>({id:d.id,label:d.document_number??"Facture",partner:"Client",dueDate:d.due_date,amountMinor:String(BigInt(String(d.total_minor))-(paid.get(d.id)??0n)+(refunded.get(d.id)??0n)-(credited.get(d.id)??0n)),direction:"in" as const,currency:d.currency})).filter(x=>BigInt(x.amountMinor)>0n);
 const outflows=expenseRows.map(e=>({id:e.id,label:e.expense_number??"Dépense",partner:e.description??"Charge",dueDate:e.due_date,amountMinor:String(BigInt(String(e.total_minor))-(expensePaid.get(e.id)??0n)),direction:"out" as const,currency:e.currency})).filter(x=>BigInt(x.amountMinor)>0n);
 const currencySet=new Set<string>([defaultCurrency,...invoiceRows.map(x=>x.currency),...expenseRows.map(x=>x.currency),...((balances??[]) as AccountBalance[]).map(x=>x.currency)]);
 const currencyScenarios=[...currencySet].filter(value=>/^[A-Z]{3}$/.test(value)).sort((a,b)=>a===defaultCurrency?-1:b===defaultCurrency?1:a.localeCompare(b)).map(currency=>{
  const currencyInflows=inflows.filter(item=>item.currency===currency);
  const currencyOutflows=outflows.filter(item=>item.currency===currency);
  const currentCash=((balances??[]) as AccountBalance[]).filter(account=>account.currency===currency&&account.status==="active").reduce((sum,account)=>sum+BigInt(String(account.balance_minor)),0n);
  const items=[...currencyInflows,...currencyOutflows].map(item=>({...item,dueDate:item.dueDate&&item.dueDate<today?today:item.dueDate??""}));
  const totalIn=currencyInflows.reduce((sum,item)=>sum+BigInt(item.amountMinor),0n);
  const totalOut=currencyOutflows.reduce((sum,item)=>sum+BigInt(item.amountMinor),0n);
  return {currency,currentCash,items,totalIn,totalOut,undated:items.filter(item=>!item.dueDate).length,inflowCount:currencyInflows.length,outflowCount:currencyOutflows.length};
 });
 const safeError=Boolean(dataError);
 return <WorkspaceShell organizationId={organizationId} organizationName={org.name} active="cash" canManageFinance canManageTeam={["owner","admin"].includes(membership.role)} canViewAudit={["owner","admin"].includes(membership.role)}>
  <main className="workspace-content forecast-page">
   <section className="workspace-intro"><p className="eyebrow">TRÉSORERIE / ANTICIPATION</p><h1>Prévisions de trésorerie.</h1><p>Projetez les entrées et sorties attendues à partir des factures clients et dépenses approuvées. Les prévisions restent distinctes du solde bancaire réel.</p><Link className="cash-reconciliation-link" href={`/app/${organizationId}/cash`}>← Retour à la trésorerie</Link></section>
   {safeError?<section className="workspace-section"><p className="auth-error">Impossible de construire une prévision fiable : une ou plusieurs sources financières sont indisponibles.</p></section>:<>
    {currencyScenarios.map(scenario=><section className="forecast-currency-section" key={scenario.currency}>
     <div className="forecast-currency-heading"><h2>Prévisions en {scenario.currency}</h2><span>Projection indépendante · aucune conversion entre devises</span></div>
     <section className="forecast-summary">
      <article><small>SOLDE ACTUEL AFFECTÉ</small><strong>{formatMinorAmount(scenario.currentCash,scenario.currency)}</strong><span>Comptes actifs uniquement</span></article>
      <article><small>CRÉANCES RESTANTES</small><strong>{formatMinorAmount(scenario.totalIn,scenario.currency)}</strong><span>{scenario.inflowCount} facture(s) ouvertes</span></article>
      <article><small>CHARGES À PAYER</small><strong>{formatMinorAmount(scenario.totalOut,scenario.currency)}</strong><span>{scenario.outflowCount} dépense(s) approuvée(s)</span></article>
      <article><small>FLUX NET ATTENDU</small><strong>{formatMinorAmount(scenario.totalIn-scenario.totalOut,scenario.currency)}</strong><span>Avant prise en compte des dates</span></article>
     </section>
     <CashForecast items={scenario.items} startingBalance={String(scenario.currentCash)} currency={scenario.currency} today={today}/>
     {scenario.undated>0&&<p className="forecast-note">{scenario.undated} opération(s) sans date d’échéance ne sont pas positionnées dans la projection. Complétez leurs échéances pour les intégrer.</p>}
    </section>)}
    <p className="forecast-note">Méthode : créances = factures ouvertes − paiements − avoirs émis + remboursements ; charges = dépenses approuvées − paiements sortants. Les échéances dépassées sont positionnées à aujourd’hui. Les opérations non affectées à un compte ne sont pas ajoutées au solde actuel. Projection indicative, non assimilable à une promesse d’encaissement.</p>
   </>}
  </main>
 </WorkspaceShell>;
}
