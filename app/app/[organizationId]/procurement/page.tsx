import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { PurchaseOrderCreateForm, PurchaseOrderWorkflow } from "../procurement-forms";
import { SupplierPortalAccess } from "../supplier-portal-access";
import { SupplierResponseReview } from "../supplier-response-review";
import { ReceiptQualityReview } from "../receipt-quality-review";
import { SupplierClaimCenter } from "../supplier-claim-center";
import { SupplierRfqCreateForm, SupplierRfqRegister } from "../rfq-forms";
import { SupplierProfileForm } from "../supplier-profile-form";
import { ProcurementCatalog } from "../procurement-catalog";

export const dynamic = "force-dynamic";
const statusLabels: Record<string,string> = {
  draft:"Brouillon", pending_approval:"En attente d’approbation", approved:"Approuvé", rejected:"Rejeté",
  issued:"Émis", partially_received:"Partiellement réceptionné", received:"Réceptionné", cancelled:"Annulé",
};
const statusTone: Record<string,string> = {
  draft:"draft", pending_approval:"pending", approved:"approved", rejected:"rejected", issued:"issued",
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

  const [{data:orders,error:ordersError},{data:suppliers,error:suppliersError},{data:expenses,error:expensesError},{data:cashAccounts,error:cashAccountsError}] = await Promise.all([
    supabase.from("purchase_orders").select("id,order_number,supplier_contact_id,description,status,currency,issue_date,expected_date,subtotal_minor,tax_minor,total_minor,notes,created_by,submitted_at,approved_by,approved_at,issued_at,rejection_reason,rejected_by,rejected_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(100),
    supabase.from("business_contacts").select("id,display_name").eq("organization_id",organizationId).in("kind",["supplier","both"]).is("archived_at",null).order("display_name"),
    supabase.from("expenses").select("id,expense_number,supplier_contact_id,currency,description,total_minor,status,purchase_order_id").eq("organization_id",organizationId).eq("status","draft").is("purchase_order_id",null).limit(200),
    supabase.from("cash_accounts").select("id,name,currency").eq("organization_id",organizationId).eq("status","active").order("name"),
  ]);
  const [{data:rfqs,error:rfqsError},{data:rfqSuppliers,error:rfqSuppliersError},{data:rfqLines,error:rfqLinesError},{data:rfqQuotes,error:rfqQuotesError}] = await Promise.all([
    supabase.from("supplier_rfqs").select("id,rfq_number,title,description,currency,status,response_deadline,purchase_order_id,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(100),
    supabase.from("supplier_rfq_suppliers").select("rfq_id,supplier_contact_id,response_status").eq("organization_id",organizationId),
    supabase.from("supplier_rfq_lines").select("id,rfq_id,description,quantity,position,procurement_item_id,unit_of_measure").eq("organization_id",organizationId).order("position"),
    supabase.from("supplier_rfq_quotes").select("id,rfq_id,supplier_contact_id,quote_reference,total_minor,subtotal_minor,tax_minor,delivery_days,valid_until,status,submitted_at").eq("organization_id",organizationId),
  ]);
  const expenseIds=(expenses??[]).map(e=>e.id);
  const {data:expenseLines,error:expenseLinesError}=expenseIds.length
    ? await supabase.from("expense_lines").select("id,expense_id,description,quantity,unit_price_minor,tax_rate,line_total_minor").eq("organization_id",organizationId).in("expense_id",expenseIds).order("position")
    : {data:[],error:null};
  const orderIds=(orders??[]).map(o=>o.id);
  const [{data:lines,error:linesError},{data:receipts,error:receiptsError}] = orderIds.length ? await Promise.all([
    supabase.from("purchase_order_lines").select("id,purchase_order_id,description,quantity,received_quantity,unit_price_minor,line_subtotal_minor,line_tax_minor,line_total_minor,tax_rate,position,procurement_item_id,unit_of_measure").eq("organization_id",organizationId).in("purchase_order_id",orderIds).order("position"),
    supabase.from("goods_receipts").select("id,purchase_order_id,receipt_number,received_on,notes,created_at").eq("organization_id",organizationId).in("purchase_order_id",orderIds).order("received_on",{ascending:false}),
  ]) : [{data:[],error:null},{data:[],error:null}];
  const receiptIds=(receipts??[]).map(r=>r.id);
  const {data:receiptLines,error:receiptLinesError}=receiptIds.length
    ? await supabase.from("goods_receipt_lines").select("id,receipt_id,purchase_order_line_id,quantity").eq("organization_id",organizationId).in("receipt_id",receiptIds)
    : {data:[],error:null};
  const {data:receiptInspections,error:receiptInspectionsError}=receiptIds.length
    ? await supabase.from("goods_receipt_inspections").select("id,receipt_id,receipt_line_id,disposition,quantity,reason,inspected_at").eq("organization_id",organizationId).in("receipt_id",receiptIds).order("inspected_at",{ascending:false})
    : {data:[],error:null};
  const {data:supplierResponses,error:supplierResponsesError}=canManage
    ? await supabase.rpc("list_purchase_order_supplier_responses",{target_organization_id:organizationId})
    : {data:[],error:null};
  const supplierResponseList=Array.isArray(supplierResponses)?supplierResponses:[];
  const {data:supplierClaims,error:supplierClaimsError}=orderIds.length
    ? await supabase.from("purchase_order_supplier_claims").select("id,organization_id,purchase_order_id,claim_number,category,severity,requested_resolution,status,subject,description,created_at,affected_quantity,requested_amount_minor,currency,supplier_response_due_at,resolution_code,resolution_note,supplier_credit_note_reference,supplier_credit_amount_minor").eq("organization_id",organizationId).in("purchase_order_id",orderIds).order("created_at",{ascending:false})
    : {data:[],error:null};
  const claimIds=(supplierClaims??[]).map(claim=>claim.id);
  const {data:supplierRefunds,error:supplierRefundsError}=claimIds.length
    ? await supabase.from("supplier_refunds").select("id,claim_id,amount_minor,currency,received_on,method,reference").eq("organization_id",organizationId).in("claim_id",claimIds).order("received_on",{ascending:false})
    : {data:[],error:null};
  const [{data:supplierClaimEvents,error:supplierClaimEventsError},{data:supplierClaimResponses,error:supplierClaimResponsesError}]=claimIds.length
    ? await Promise.all([
      supabase.from("purchase_order_supplier_claim_events").select("claim_id,event_type,from_status,to_status,actor_kind,note,created_at").eq("organization_id",organizationId).in("claim_id",claimIds).order("created_at",{ascending:false}),
      supabase.from("purchase_order_supplier_claim_responses").select("claim_id,decision,proposed_resolution,proposed_amount_minor,message,submitted_at").eq("organization_id",organizationId).in("claim_id",claimIds).order("submitted_at",{ascending:false}),
    ])
    : [{data:[],error:null},{data:[],error:null}];
  const supplierMap=new Map((suppliers??[]).map(s=>[s.id,s.display_name]));
  const linesByOrder=new Map<string,NonNullable<typeof lines>>();
  for(const line of lines??[])linesByOrder.set(line.purchase_order_id,[...(linesByOrder.get(line.purchase_order_id)??[]),line]);
  const receiptsByOrder=new Map<string,NonNullable<typeof receipts>>();
  for(const receipt of receipts??[])receiptsByOrder.set(receipt.purchase_order_id,[...(receiptsByOrder.get(receipt.purchase_order_id)??[]),receipt]);
  const receiptLinesByReceipt=new Map<string,NonNullable<typeof receiptLines>>();
  for(const line of receiptLines??[])receiptLinesByReceipt.set(line.receipt_id,[...(receiptLinesByReceipt.get(line.receipt_id)??[]),line]);
  const expenseLinesByExpense=new Map<string,NonNullable<typeof expenseLines>>();
  for(const line of expenseLines??[])expenseLinesByExpense.set(line.expense_id,[...(expenseLinesByExpense.get(line.expense_id)??[]),line]);
  const claimsByOrder=new Map<string,NonNullable<typeof supplierClaims>>();
  for(const claim of supplierClaims??[])claimsByOrder.set(claim.purchase_order_id,[...(claimsByOrder.get(claim.purchase_order_id)??[]),claim]);
  const receiptLineToOrderLine=new Map((receiptLines??[]).map(line=>[line.id,line.purchase_order_line_id]));
  const acceptedByOrderLine=new Map<string,number>();
  for(const inspection of receiptInspections??[]){
    if(inspection.disposition!=="accepted")continue;
    const orderLineId=receiptLineToOrderLine.get(inspection.receipt_line_id);
    if(orderLineId)acceptedByOrderLine.set(orderLineId,(acceptedByOrderLine.get(orderLineId)??0)+Number(inspection.quantity));
  }
  const [{data:catalogItems,error:catalogItemsError},{data:supplierOffers,error:supplierOffersError}]=await Promise.all([supabase.from("procurement_items").select("id,item_code,name,item_type,category,unit_of_measure,is_active").eq("organization_id",organizationId).order("name"),supabase.from("supplier_item_offers").select("id,item_id,supplier_contact_id,unit_of_measure,currency,unit_price_minor,minimum_order_quantity,lead_time_days,valid_from,valid_until,supplier_item_code").eq("organization_id",organizationId).order("unit_price_minor")]);
  const loadError=ordersError??suppliersError??expensesError??cashAccountsError??expenseLinesError??linesError??receiptsError??receiptLinesError??receiptInspectionsError??supplierResponsesError??supplierClaimsError??supplierClaimEventsError??supplierClaimResponsesError??supplierRefundsError??rfqsError??rfqSuppliersError??rfqLinesError??rfqQuotesError??catalogItemsError??supplierOffersError;
  const {data:supplierProfiles}=await supabase.from("supplier_profiles").select("supplier_contact_id,category,website,contact_person,payment_terms,preferred_currency,delivery_zones,certifications,internal_notes,status").eq("organization_id",organizationId);
  const profileMap=new Map((supplierProfiles??[]).map(profile=>[profile.supplier_contact_id,profile]));
  const supplierScorecards=(suppliers??[]).map(supplier=>{
    const supplierOrders=(orders??[]).filter(order=>order.supplier_contact_id===supplier.id&&["issued","partially_received","received"].includes(order.status));
    const supplierRfqs=(rfqSuppliers??[]).filter(item=>item.supplier_contact_id===supplier.id);
    const responded=supplierRfqs.filter(item=>item.response_status==="quoted"||item.response_status==="declined").length;
    const totalUnits=supplierOrders.reduce((sum,order)=>sum+(linesByOrder.get(order.id)??[]).reduce((n,line)=>n+Number(line.quantity),0),0);
    const receivedUnits=supplierOrders.reduce((sum,order)=>sum+(linesByOrder.get(order.id)??[]).reduce((n,line)=>n+Number(line.received_quantity),0),0);
    const completed=supplierOrders.filter(order=>order.status==="received");
    const onTime=completed.filter(order=>!order.expected_date||(receiptsByOrder.get(order.id)??[]).some(receipt=>receipt.received_on<=order.expected_date!)).length;
    const delivery=totalUnits?Math.min(100,Math.round(receivedUnits/totalUnits*100)):null;
    const punctuality=completed.length?Math.round(onTime/completed.length*100):null;
    const responsiveness=supplierRfqs.length?Math.round(responded/supplierRfqs.length*100):null;
    const components=[delivery,punctuality,responsiveness].filter((v):v is number=>v!==null);
    const score=components.length?Math.round(components.reduce((a,b)=>a+b,0)/components.length):null;
    return {id:supplier.id,name:supplier.display_name,orders:supplierOrders.length,rfqs:supplierRfqs.length,delivery,punctuality,responsiveness,score,profile:profileMap.get(supplier.id)??null};
  }).sort((a,b)=>(b.score??-1)-(a.score??-1)||a.name.localeCompare(b.name,"fr"));
  const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const today=[ "year","month","day" ].map(type=>todayParts.find(p=>p.type===type)?.value??"").join("-");

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="procurement" canViewAudit={["owner","admin"].includes(membership.role)} canManageTeam={["owner","admin"].includes(membership.role)} canManageFinance={canManage}>
    <main className="workspace-content procurement-page">
      <section className="workspace-intro"><p className="eyebrow">ACHATS / APPROVISIONNEMENT</p><h1>Commandes fournisseurs.</h1><p>Préparez les achats, obtenez une approbation indépendante, suivez les réceptions et rapprochez les factures fournisseurs.</p></section>
      <section className="procurement-summary" aria-label="Synthèse des commandes">
        {(["draft","pending_approval","rejected","issued","partially_received","received"] as const).map(status=><article key={status}><small>{statusLabels[status]}</small><strong>{(orders??[]).filter(o=>o.status===status).length}</strong></article>)}
      </section>
      {canEdit&&<section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">NOUVEL ENGAGEMENT</p><h2>Créer un bon de commande</h2></div><span>Devise : {organization.currency_code}</span></div><div className="workspace-create"><PurchaseOrderCreateForm organizationId={organizationId} currency={organization.currency_code} today={today} suppliers={suppliers??[]}/></div></section>}
      <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">CONSULTATIONS FOURNISSEURS</p><h2>Demandes de cotation et comparateur</h2></div><span>{rfqs?.length??0} consultation(s)</span></div>
        {canManage&&<div className="workspace-create"><SupplierRfqCreateForm organizationId={organizationId} currency={organization.currency_code} today={today} suppliers={suppliers??[]} catalogItems={catalogItems??[]}/></div>}
        {loadError?<p className="auth-error">Impossible de charger les consultations et offres fournisseurs.</p>:<SupplierRfqRegister organizationId={organizationId} today={today} canManage={canManage} supplierNames={Object.fromEntries((suppliers??[]).map(s=>[s.id,s.display_name]))} rfqs={(rfqs??[]).map(rfq=>({ ...rfq, lines:(rfqLines??[]).filter(l=>l.rfq_id===rfq.id), suppliers:(rfqSuppliers??[]).filter(x=>x.rfq_id===rfq.id), quotes:(rfqQuotes??[]).filter(q=>q.rfq_id===rfq.id) }))}/>}
      </section>
      <ProcurementCatalog organizationId={organizationId} currency={organization.currency_code} today={today} items={catalogItems??[]} suppliers={suppliers??[]} offers={supplierOffers??[]} canManage={canManage}/>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">PILOTAGE FOURNISSEURS</p><h2>Évaluation des partenaires</h2></div><span>{supplierScorecards.length} fournisseur(s)</span></div>
        <p className="procurement-policy-note">Indicateurs calculés à partir des commandes émises, des quantités réceptionnées et des réponses aux consultations enregistrées dans PACTORA. Un fournisseur sans historique suffisant n'est pas noté.</p>
        {supplierScorecards.length?<div className="procurement-order-list">{supplierScorecards.map(supplier=><article className="procurement-order-card" key={supplier.id}>
          <header><div><h3>{supplier.name}</h3><p>{supplier.orders} commande(s) émise(s) · {supplier.rfqs} consultation(s) reçue(s)</p></div><span className={"procurement-status "+(supplier.score===null?"procurement-status-draft":supplier.score>=80?"procurement-status-complete":supplier.score>=60?"procurement-status-pending":"procurement-status-cancelled")}>{supplier.score===null?"Non évalué":supplier.score+" / 100"}</span></header>
          <div className="procurement-order-total"><strong>{supplier.delivery===null?"—":supplier.delivery+" %"}<small> Réception des quantités</small></strong><strong>{supplier.punctuality===null?"—":supplier.punctuality+" %"}<small> Respect des délais</small></strong><strong>{supplier.responsiveness===null?"—":supplier.responsiveness+" %"}<small> Réponse aux consultations</small></strong></div>
          {canManage&&<SupplierProfileForm organizationId={organizationId} supplierContactId={supplier.id} profile={supplier.profile}/ >}
          <p className="procurement-policy-note">Dossier : {supplier.profile?.category||"Catégorie à renseigner"} · {supplier.profile?.status==="approved"?"Approuvé":supplier.profile?.status==="on_hold"?"En suspension":"En attente"} · {supplier.profile?.delivery_zones?.length??0} zone(s) de livraison</p>
        </article>)}</div>:<div className="workspace-empty"><h3>Aucun fournisseur enregistré.</h3><p>Ajoutez des fournisseurs au CRM pour commencer à construire votre panel.</p></div>}
      </section>
      <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">REGISTRE DES ACHATS</p><h2>Commandes et réceptions</h2></div><span>{orders?.length??0} commande(s)</span></div>
        {loadError?<p className="auth-error">Impossible de charger l’ensemble du registre achats. Aucune liste partielle n’est affichée ; vérifiez les migrations et les droits de lecture.</p>:orders?.length?<div className="procurement-order-list">{orders.map(order=>{
          const orderLines=linesByOrder.get(order.id)??[];
          const orderReceipts=receiptsByOrder.get(order.id)??[];
          const matchedExpenses=(expenses??[]).filter(e=>e.supplier_contact_id===order.supplier_contact_id&&e.currency===order.currency).map(e=>({...e,lines:expenseLinesByExpense.get(e.id)??[]}));
          const received=orderLines.reduce((sum,line)=>sum+Number(line.received_quantity),0);
          const ordered=orderLines.reduce((sum,line)=>sum+Number(line.quantity),0);
          return <article className="procurement-order-card" key={order.id}>
            <header><div><small>{order.order_number} · {order.issue_date}</small><h3>{order.description}</h3><p>{supplierMap.get(order.supplier_contact_id)??"Fournisseur"}{order.expected_date?" · Réception prévue "+order.expected_date:""}</p></div><span className={"procurement-status procurement-status-"+(statusTone[order.status]??"draft")}>{statusLabels[order.status]??order.status}</span></header>
             {order.status==="rejected"&&<p className="procurement-rejection-note"><strong>Motif du rejet :</strong> {order.rejection_reason} <span>· Décision le {order.rejected_at?new Date(order.rejected_at).toLocaleString("fr-FR"):"date inconnue"}</span></p>}
            <div className="procurement-order-total"><strong>{formatMinorAmount(BigInt(String(order.total_minor)),order.currency)}</strong><span>{orderLines.length} ligne(s) · {ordered?((received/ordered)*100).toFixed(0):0}% reçu</span></div>
            <div className="procurement-order-lines">{orderLines.map(line=><div key={line.id}><span>{line.description}</span><strong>{Number(line.received_quantity).toLocaleString("fr-FR")} / {Number(line.quantity).toLocaleString("fr-FR")}</strong></div>)}</div>
            <PurchaseOrderWorkflow organizationId={organizationId} order={{id:order.id,status:order.status,createdBy:order.created_by}} lines={orderLines.map(line=>({...line,acceptedQuantity:acceptedByOrderLine.get(line.id)??0}))} today={today} canManage={canManage} currentUserId={auth.user.id} expenses={matchedExpenses}/>
             {canManage&&["issued","partially_received","received"].includes(order.status)&&<SupplierPortalAccess organizationId={organizationId} purchaseOrderId={order.id}/>}
             <SupplierClaimCenter organizationId={organizationId} purchaseOrderId={order.id} canManage={canManage} canOpenClaim={canManage&&["issued","partially_received","received"].includes(order.status)}
               lines={orderLines} receiptLines={(receiptsByOrder.get(order.id)??[]).flatMap(receipt=>receiptLinesByReceipt.get(receipt.id)??[])}
               inspections={(receiptInspections??[]).filter(item=>(receiptsByOrder.get(order.id)??[]).some(receipt=>receipt.id===item.receipt_id))}
               claims={claimsByOrder.get(order.id)??[]}
               events={(supplierClaimEvents??[]).filter(event=>(claimsByOrder.get(order.id)??[]).some(claim=>claim.id===event.claim_id))}
               responses={(supplierClaimResponses??[]).filter(response=>(claimsByOrder.get(order.id)??[]).some(claim=>claim.id===response.claim_id))} cashAccounts={cashAccounts??[]} refunds={supplierRefunds??[]} today={today}/>
             {canManage&&supplierResponseList.filter(response=>response.purchase_order_id===order.id).map(response=><details className="supplier-response-history" key={response.id}><summary>Réponse fournisseur · {response.decision==="accepted"?"Acceptée":response.decision==="declined"?"Déclinée":"Modification demandée"}</summary><p><strong>{response.supplier_name}</strong> · {new Date(response.submitted_at).toLocaleString("fr-FR")}</p>{response.proposed_delivery_date&&<p>Date proposée : {response.proposed_delivery_date}</p>}{response.message&&<p>{response.message}</p>}<SupplierResponseReview organizationId={organizationId} purchaseOrderId={order.id} responseId={response.id} review={response.review??null}/></details>)}
            {orderReceipts.length>0&&<details className="procurement-receipt-history"><summary>{orderReceipts.length} réception(s) enregistrée(s)</summary>{orderReceipts.map(receipt=><div key={receipt.id}><strong>{receipt.receipt_number}</strong><span>{receipt.received_on}</span><small>{(receiptLinesByReceipt.get(receipt.id)??[]).map(x=>Number(x.quantity).toLocaleString("fr-FR")).join(" · ")} unité(s)</small><ReceiptQualityReview organizationId={organizationId} receiptId={receipt.id} canManage={canManage} lines={(receiptLinesByReceipt.get(receipt.id)??[]).map(x=>({...x,description:orderLines.find(line=>line.id===x.purchase_order_line_id)?.description??null}))} inspections={(receiptInspections??[]).filter(item=>item.receipt_id===receipt.id)}/></div>)}</details>}
            <footer><span>Créée le {new Date(order.issue_date+"T12:00:00").toLocaleDateString("fr-FR")}</span><Link href={"/app/"+organizationId+"/expenses"}>Registre des dépenses ↗</Link></footer>
          </article>;
        })}</div>:<div className="workspace-empty"><h3>Aucune commande fournisseur.</h3><p>Créez un brouillon pour lancer le cycle d’approvisionnement de votre organisation.</p></div>}
      </section>
      <p className="procurement-policy-note">Une commande soumise devient non modifiable. Son approbation exige un responsable différent du créateur. Les réceptions sont conservées dans un journal append-only ; une facture fournisseur ne peut être rapprochée que si le fournisseur et la devise correspondent et si le montant cumulé ne dépasse pas le bon de commande.</p>
    </main>
  </WorkspaceShell>;
}
