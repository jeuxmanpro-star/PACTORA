import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { PurchaseOrderCreateForm, PurchaseOrderWorkflow } from "../procurement-forms";
import { SupplierRfqCreateForm, SupplierRfqRegister } from "../rfq-forms";

export const dynamic = "force-dynamic";
const statusLabels: Record<string,string> = {
  draft:"Brouillon", pending_approval:"En attente d’approbation", approved:"Approuvé",
  issued:"Émis", partially_received:"Partiellement réceptionné", received:"Réceptionné", cancelled:"Annulé",
};
const statusTone: Record<string,string> = {
  draft:"draft", pending_approval:"pending", approved:"approved", issued:"issued",
  partially_received:"partial", received:"complete", cancelled:"cancelled",
};

export default async function ProcurementPage({params}:{params:Promise<{organizationId:string}>}) {
  const {organizationId}=await params;
  let supabase; try { supabase=await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const {data:auth}=await supabase.auth.getUser(); if(!auth.user) redirect("/auth/sign-in");
  const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
  if(membership?.status!=="active") notFound();
  const canEdit=membership.role!=="viewer";
  const canManage=["owner","admin","manager"].includes(membership.role);
  const {data:organization,error:orgError}=await supabase.from("organizations").select("id,name,currency_code,timezone").eq("id",organizationId).maybeSingle();
  if(orgError||!organization) notFound();

  const [{data:orders,error:ordersError},{data:suppliers,error:suppliersError},{data:expenses,error:expensesError},{data:rfqs,error:rfqsError}] = await Promise.all([
    supabase.from("purchase_orders").select("id,order_number,supplier_contact_id,description,status,currency,issue_date,expected_date,subtotal_minor,tax_minor,total_minor,notes,created_by,submitted_at,approved_by,approved_at,issued_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(100),
    supabase.from("business_contacts").select("id,display_name").eq("organization_id",organizationId).in("kind",["supplier","both"]).is("archived_at",null).order("display_name"),
    supabase.from("expenses").select("id,expense_number,supplier_contact_id,currency,description,total_minor,status,purchase_order_id").eq("organization_id",organizationId).eq("status","draft").is("purchase_order_id",null).limit(200),
    supabase.from("supplier_rfqs").select("id,rfq_number,title,description,currency,status,response_deadline,purchase_order_id,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(50),
  ]);
  const rfqIds=(rfqs??[]).map(rfq=>rfq.id);
  const [{data:rfqLines,error:rfqLinesError},{data:rfqSuppliers,error:rfqSuppliersError},{data:rfqQuotes,error:rfqQuotesError}] = rfqIds.length ? await Promise.all([
    supabase.from("supplier_rfq_lines").select("id,rfq_id,description,quantity,position").eq("organization_id",organizationId).in("rfq_id",rfqIds).order("position"),
    supabase.from("supplier_rfq_suppliers").select("id,rfq_id,supplier_contact_id,response_status").eq("organization_id",organizationId).in("rfq_id",rfqIds),
    supabase.from("supplier_rfq_quotes").select("id,rfq_id,supplier_contact_id,quote_reference,total_minor,subtotal_minor,tax_minor,delivery_days,valid_until,status,submitted_at,submission_channel").eq("organization_id",organizationId).in("rfq_id",rfqIds).order("total_minor"),
  ]) : [{data:[],error:null},{data:[],error:null},{data:[],error:null}];
  const orderIds=(orders??[]).map(o=>o.id);
  const [{data:lines,error:linesError},{data:receipts,error:receiptsError}] = orderIds.length ? await Promise.all([
    supabase.from("purchase_order_lines").select("id,purchase_order_id,description,quantity,received_quantity,unit_price_minor,line_subtotal_minor,line_tax_minor,line_total_minor,tax_rate,position").eq("organization_id",organizationId).in("purchase_order_id",orderIds).order("position"),
    supabase.from("goods_receipts").select("id,purchase_order_id,receipt_number,received_on,notes,created_at").eq("organization_id",organizationId).in("purchase_order_id",orderIds).order("received_on",{ascending:false}),
  ]) : [{data:[],error:null},{data:[],error:null}];
  const receiptIds=(receipts??[]).map(r=>r.id);
  const {data:receiptLines,error:receiptLinesError}=receiptIds.length
    ? await supabase.from("goods_receipt_lines").select("receipt_id,purchase_order_line_id,quantity").eq("organization_id",organizationId).in("receipt_id",receiptIds)
    : {data:[],error:null};
  const loadError=ordersError??suppliersError??expensesError??linesError??receiptsError??receiptLinesError??rfqsError??rfqLinesError??rfqSuppliersError??rfqQuotesError;
  const supplierMap=new Map((suppliers??[]).map(s=>[s.id,s.display_name]));
  const linesByOrder=new Map<string,NonNullable<typeof lines>>();
  for(const line of lines??[])linesByOrder.set(line.purchase_order_id,[...(linesByOrder.get(line.purchase_order_id)??[]),line]);
  const receiptsByOrder=new Map<string,NonNullable<typeof receipts>>();
  for(const receipt of receipts??[])receiptsByOrder.set(receipt.purchase_order_id,[...(receiptsByOrder.get(receipt.purchase_order_id)??[]),receipt]);
  const receiptLinesByReceipt=new Map<string,NonNullable<typeof receiptLines>>();
  for(const line of receiptLines??[])receiptLinesByReceipt.set(line.receipt_id,[...(receiptLinesByReceipt.get(line.receipt_id)??[]),line]);
  const rfqLinesById=new Map<string,NonNullable<typeof rfqLines>>();
  for(const line of rfqLines??[])rfqLinesById.set(line.rfq_id,[...(rfqLinesById.get(line.rfq_id)??[]),line]);
  const rfqSuppliersById=new Map<string,NonNullable<typeof rfqSuppliers>>();
  for(const supplier of rfqSuppliers??[])rfqSuppliersById.set(supplier.rfq_id,[...(rfqSuppliersById.get(supplier.rfq_id)??[]),supplier]);
  const rfqQuotesById=new Map<string,NonNullable<typeof rfqQuotes>>();
  for(const quote of rfqQuotes??[])rfqQuotesById.set(quote.rfq_id,[...(rfqQuotesById.get(quote.rfq_id)??[]),quote]);
  const rfqRegister=(rfqs??[]).map(rfq=>({
    ...rfq,
    lines:rfqLinesById.get(rfq.id)??[],
    suppliers:rfqSuppliersById.get(rfq.id)??[],
    quotes:rfqQuotesById.get(rfq.id)??[],
  }));
  const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const today=[ "year","month","day" ].map(type=>todayParts.find(p=>p.type===type)?.value??"").join("-");

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="procurement" canViewAudit={["owner","admin"].includes(membership.role)} canManageTeam={["owner","admin"].includes(membership.role)} canManageFinance={canManage}>
    <main className="workspace-content procurement-page">
      <section className="workspace-intro"><p className="eyebrow">ACHATS / APPROVISIONNEMENT</p><h1>Commandes fournisseurs.</h1><p>Préparez les achats, obtenez une approbation indépendante, suivez les réceptions et rapprochez les factures fournisseurs.</p></section>
      <section className="procurement-summary" aria-label="Synthèse des commandes">
        {(["draft","pending_approval","issued","partially_received","received"] as const).map(status=><article key={status}><small>{statusLabels[status]}</small><strong>{(orders??[]).filter(o=>o.status===status).length}</strong></article>)}
      </section>
      {canEdit&&<section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">NOUVEL ENGAGEMENT</p><h2>Créer un bon de commande</h2></div><span>Devise : {organization.currency_code}</span></div><div className="workspace-create"><PurchaseOrderCreateForm organizationId={organizationId} currency={organization.currency_code} today={today} suppliers={suppliers??[]}/></div></section>}
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">MISE EN CONCURRENCE</p><h2>Consultations fournisseurs</h2></div><span>{rfqRegister.length} consultation(s)</span></div>
        {canManage&&<div className="workspace-create"><SupplierRfqCreateForm organizationId={organizationId} currency={organization.currency_code} today={today} suppliers={suppliers??[]}/></div>}
        <SupplierRfqRegister organizationId={organizationId} rfqs={rfqRegister} supplierNames={Object.fromEntries(supplierMap)} today={today} canManage={canManage}/>
      </section>
      <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">REGISTRE DES ACHATS</p><h2>Commandes et réceptions</h2></div><span>{orders?.length??0} commande(s)</span></div>
        {loadError?<p className="auth-error">Impossible de charger l’ensemble du registre achats. Aucune liste partielle n’est affichée ; vérifiez les migrations et les droits de lecture.</p>:orders?.length?<div className="procurement-order-list">{orders.map(order=>{
          const orderLines=linesByOrder.get(order.id)??[];
          const orderReceipts=receiptsByOrder.get(order.id)??[];
          const matchedExpenses=(expenses??[]).filter(e=>e.supplier_contact_id===order.supplier_contact_id&&e.currency===order.currency);
          const received=orderLines.reduce((sum,line)=>sum+Number(line.received_quantity),0);
          const ordered=orderLines.reduce((sum,line)=>sum+Number(line.quantity),0);
          return <article className="procurement-order-card" key={order.id}>
            <header><div><small>{order.order_number} · {order.issue_date}</small><h3>{order.description}</h3><p>{supplierMap.get(order.supplier_contact_id)??"Fournisseur"}{order.expected_date?" · Réception prévue "+order.expected_date:""}</p></div><span className={"procurement-status procurement-status-"+(statusTone[order.status]??"draft")}>{statusLabels[order.status]??order.status}</span></header>
            <div className="procurement-order-total"><strong>{formatMinorAmount(BigInt(String(order.total_minor)),order.currency)}</strong><span>{orderLines.length} ligne(s) · {ordered?((received/ordered)*100).toFixed(0):0}% reçu</span></div>
            <div className="procurement-order-lines">{orderLines.map(line=><div key={line.id}><span>{line.description}</span><strong>{Number(line.received_quantity).toLocaleString("fr-FR")} / {Number(line.quantity).toLocaleString("fr-FR")}</strong></div>)}</div>
            <PurchaseOrderWorkflow organizationId={organizationId} order={{id:order.id,status:order.status}} lines={orderLines} today={today} canManage={canManage} expenses={matchedExpenses}/>
            {orderReceipts.length>0&&<details className="procurement-receipt-history"><summary>{orderReceipts.length} réception(s) enregistrée(s)</summary>{orderReceipts.map(receipt=><div key={receipt.id}><strong>{receipt.receipt_number}</strong><span>{receipt.received_on}</span><small>{(receiptLinesByReceipt.get(receipt.id)??[]).map(x=>Number(x.quantity).toLocaleString("fr-FR")).join(" · ")} unité(s)</small></div>)}</details>}
            <footer><span>Créée le {new Date(order.issue_date+"T12:00:00").toLocaleDateString("fr-FR")}</span><Link href={"/app/"+organizationId+"/expenses"}>Registre des dépenses ↗</Link></footer>
          </article>;
        })}</div>:<div className="workspace-empty"><h3>Aucune commande fournisseur.</h3><p>Créez un brouillon pour lancer le cycle d’approvisionnement de votre organisation.</p></div>}
      </section>
      <p className="procurement-policy-note">Une commande soumise devient non modifiable. Son approbation exige un responsable différent du créateur. Les réceptions sont conservées dans un journal append-only ; une facture fournisseur ne peut être rapprochée que si le fournisseur et la devise correspondent et si le montant cumulé ne dépasse pas le bon de commande.</p>
    </main>
  </WorkspaceShell>;
}
