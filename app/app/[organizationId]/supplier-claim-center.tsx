"use client";
import {useActionState} from "react";
import {formatMinorAmount} from "@/lib/money";
import {openSupplierClaimAction,createSupplierClaimPortalLinkAction,reviewSupplierClaimAction} from "./procurement-actions";
import {SupplierRefundReceipt} from "./supplier-refund-receipt";

type Line={id:string;description:string;quantity:number|string};
type ReceiptLine={id:string;receipt_id:string;purchase_order_line_id:string;quantity:number|string};
type Inspection={id:string;receipt_line_id:string;disposition:string;quantity:number|string;reason:string|null;inspected_at:string};
type Claim={id:string;claim_number:string;category:string;severity:string;requested_resolution:string;status:string;subject:string;description:string;created_at:string;affected_quantity:number|string|null;requested_amount_minor:number|string|null;currency:string;supplier_response_due_at:string|null;resolution_code:string|null;resolution_note:string|null;supplier_credit_note_reference:string|null;supplier_credit_amount_minor:number|string|null};
type Event={claim_id:string;event_type:string;from_status:string|null;to_status:string|null;actor_kind:string;note:string|null;created_at:string};
type Response={claim_id:string;decision:string;proposed_resolution:string|null;proposed_amount_minor:number|string|null;message:string|null;submitted_at:string};
type CashAccount={id:string;name:string;currency:string};
type Refund={id:string;claim_id:string;amount_minor:number|string;currency:string;received_on:string;method:string;reference:string};
const statusLabel:Record<string,string>={open:"Ouverte",awaiting_supplier:"En attente du fournisseur",response_received:"Réponse reçue",under_review:"En examen",resolved:"Résolue",closed:"Clôturée"};
const categoryLabel:Record<string,string>={short_delivery:"Livraison incomplète",damaged_goods:"Marchandise endommagée",quality_rejection:"Rejet qualité",pricing:"Écart de prix",documentation:"Documents manquants",other:"Autre"};
const resolutionLabel:Record<string,string>={replacement_goods:"Remplacement",supplier_credit_note:"Avoir fournisseur",refund:"Remboursement",price_correction:"Correction de prix",written_explanation:"Explication écrite"};
const outcomeLabel:Record<string,string>={replacement_received:"Remplacement reçu",supplier_credit_note_received:"Avoir reçu",refund_received:"Remboursement reçu",price_correction_confirmed:"Correction de prix confirmée",explanation_accepted:"Explication acceptée",claim_rejected:"Réclamation rejetée",no_action:"Sans action complémentaire"};
const eventLabel:Record<string,string>={claim_opened:"Réclamation ouverte",portal_link_created:"Lien fournisseur créé",supplier_response_received:"Réponse fournisseur reçue",review_started:"Examen démarré",supplier_follow_up_requested:"Complément demandé",claim_resolved:"Réclamation résolue",claim_closed:"Dossier clôturé"};
function date(value:string){return new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short"}).format(new Date(value));}
function CreateClaimLink({organizationId,claimId}:{organizationId:string;claimId:string}){
 const [state,action,pending]=useActionState(createSupplierClaimPortalLinkAction,{});
 return <form action={action} className="supplier-claim-link-form"><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="claimId" value={claimId}/><label>Validité du lien<select name="validDays" defaultValue="14"><option value="7">7 jours</option><option value="14">14 jours</option><option value="30">30 jours</option></select></label><button className="quiet-button" disabled={pending}>{pending?"Création…":"Créer / renouveler le lien fournisseur"}</button>{state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}{state.token&&<p className="supplier-claim-generated-link"><a href={"/supplier/claim/"+state.token} target="_blank" rel="noreferrer">Ouvrir le portail fournisseur ↗</a><button type="button" className="quiet-button" onClick={()=>navigator.clipboard?.writeText(window.location.origin+"/supplier/claim/"+state.token)}>Copier le lien sécurisé</button></p>}</form>;
}
function ClaimReview({organizationId,claim}:{organizationId:string;claim:Claim}){
 const [state,action,pending]=useActionState(reviewSupplierClaimAction,{});
 if(claim.status==="closed")return null;
 return <details className="supplier-claim-review"><summary>Traiter / résoudre le dossier</summary><form action={action}><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="claimId" value={claim.id}/><label>Décision<select name="action" defaultValue="start_review"><option value="start_review">Placer en examen</option><option value="request_follow_up">Demander un complément au fournisseur</option><option value="resolve">Enregistrer une résolution</option><option value="close">Clôturer (après résolution)</option></select></label><label>Résolution<select name="resolutionCode" defaultValue=""><option value="">Sans résolution</option>{Object.entries(outcomeLabel).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>Référence de l&apos;avoir fournisseur (si reçu)<input name="creditNoteReference" maxLength={160}/></label><label>Montant de l&apos;avoir en unité monétaire mineure<input name="creditAmountMinor" type="number" min="1" step="1"/></label><label>Note / justification<textarea name="note" rows={3} maxLength={3000} placeholder="Décrivez la décision et les éléments vérifiés…"/></label>{state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}<button className="quiet-button" disabled={pending}>{pending?"Enregistrement…":"Enregistrer la décision"}</button></form></details>;
}
export function SupplierClaimCenter({organizationId,purchaseOrderId,canManage,canOpenClaim,lines,receiptLines,inspections,claims,events,responses,cashAccounts,refunds,today}:{organizationId:string;purchaseOrderId:string;canManage:boolean;canOpenClaim:boolean;lines:Line[];receiptLines:ReceiptLine[];inspections:Inspection[];claims:Claim[];events:Event[];responses:Response[];cashAccounts:CashAccount[];refunds:Refund[];today:string}){
 const [state,action,pending]=useActionState(openSupplierClaimAction,{});
 return <section className="supplier-claim-center">
  <div className="supplier-claim-heading"><div><strong>Réclamations et litiges fournisseur</strong><small>{claims.length} dossier(s) · historique conservé</small></div><span>{claims.filter(x=>!["resolved","closed"].includes(x.status)).length} ouvert(s)</span></div>
  {canOpenClaim&&<details className="supplier-claim-create"><summary>Ouvrir une réclamation</summary><form action={action}>
   <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="purchaseOrderId" value={purchaseOrderId}/>
   <div className="supplier-claim-form-grid">
    <label>Type de problème<select name="category" defaultValue="other">{Object.entries(categoryLabel).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <label>Priorité<select name="severity" defaultValue="normal"><option value="low">Faible</option><option value="normal">Normale</option><option value="high">Élevée</option><option value="critical">Critique</option></select></label>
    <label>Résolution demandée<select name="requestedResolution" defaultValue="replacement_goods">{Object.entries(resolutionLabel).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <label>Ligne de commande (facultatif)<select name="purchaseOrderLineId" defaultValue=""><option value="">Non précisée</option>{lines.map(x=><option key={x.id} value={x.id}>{x.description}</option>)}</select></label>
    <label>Ligne de réception (facultatif)<select name="goodsReceiptLineId" defaultValue=""><option value="">Non précisée</option>{receiptLines.map(x=><option key={x.id} value={x.id}>{lines.find(l=>l.id===x.purchase_order_line_id)?.description??"Ligne"} · {Number(x.quantity).toLocaleString("fr-FR")}</option>)}</select></label>
    <label>Contrôle qualité associé (obligatoire pour un rejet qualité)<select name="inspectionId" defaultValue=""><option value="">Aucun</option>{inspections.map(x=><option key={x.id} value={x.id}>{x.disposition==="rejected"?"Rejet":"Acceptation"} · {Number(x.quantity).toLocaleString("fr-FR")} · {date(x.inspected_at)}</option>)}</select></label>
    <label>Quantité concernée<input name="affectedQuantity" type="number" min="0.001" step="0.001"/></label>
    <label>Montant réclamé (unité mineure)<input name="requestedAmountMinor" type="number" min="0" step="1"/></label>
    <label>Date limite de réponse<input name="responseDueAt" type="date"/></label>
    <label className="supplier-claim-subject">Objet<input name="subject" required minLength={5} maxLength={180} placeholder="Ex. Lot endommagé à la réception"/></label>
    <label className="supplier-claim-description">Description détaillée<textarea name="description" required minLength={10} maxLength={5000} rows={4} placeholder="Décrivez le problème, les quantités concernées et les faits observés…"/></label>
   </div>
   {state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}
   <button className="quiet-button" disabled={pending}>{pending?"Ouverture du dossier…":"Créer la réclamation"}</button>
  </form></details>}
  {claims.length===0?<p className="supplier-claim-empty">Aucun litige enregistré pour cette commande.</p>:<div className="supplier-claim-list">{claims.map(claim=>{
   const history=events.filter(e=>e.claim_id===claim.id);const reply=responses.filter(r=>r.claim_id===claim.id).sort((a,b)=>b.submitted_at.localeCompare(a.submitted_at))[0];
   return <article className="supplier-claim-card" key={claim.id}>
    <header><div><small>{claim.claim_number} · {categoryLabel[claim.category]??claim.category}</small><h3>{claim.subject}</h3></div><span className={"supplier-claim-status "+claim.status}>{statusLabel[claim.status]??claim.status}</span></header>
    <p>{claim.description}</p>
    <div className="supplier-claim-meta"><span>Priorité : <b>{claim.severity}</b></span><span>Demande : <b>{resolutionLabel[claim.requested_resolution]??claim.requested_resolution}</b></span>{claim.affected_quantity!==null&&<span>Quantité : <b>{Number(claim.affected_quantity).toLocaleString("fr-FR")}</b></span>}{claim.requested_amount_minor!==null&&<span>Montant : <b>{formatMinorAmount(BigInt(String(claim.requested_amount_minor)),claim.currency)}</b></span>}{claim.supplier_response_due_at&&<span>Réponse attendue avant : <b>{date(claim.supplier_response_due_at)}</b></span>}</div>
    {reply&&<div className="supplier-claim-response"><strong>Réponse fournisseur · {date(reply.submitted_at)}</strong><p>{reply.decision==="accept_claim"?"Réclamation acceptée":reply.decision==="contest_claim"?"Réclamation contestée":"Proposition de résolution : "+(resolutionLabel[reply.proposed_resolution??""]??reply.proposed_resolution)}</p>{reply.proposed_amount_minor!==null&&<p>Montant proposé : {reply.proposed_amount_minor} {claim.currency}</p>}{reply.message&&<p>{reply.message}</p>}</div>}
    {claim.resolution_code&&<div className="supplier-claim-resolution"><strong>Résolution : {outcomeLabel[claim.resolution_code]??claim.resolution_code}</strong>{claim.resolution_note&&<p>{claim.resolution_note}</p>}{claim.supplier_credit_note_reference&&<p>Avoir fournisseur : {claim.supplier_credit_note_reference} · {formatMinorAmount(BigInt(String(claim.supplier_credit_amount_minor)),claim.currency)}</p>}<small>L&apos;avoir reçu est versé au registre des crédits fournisseurs. Son affectation à une facture reste une décision distincte et ne crée aucun mouvement de trésorerie.</small></div>}
    {canManage&&!['resolved','closed'].includes(claim.status)&&<CreateClaimLink organizationId={organizationId} claimId={claim.id}/>}
    {canManage&&<ClaimReview organizationId={organizationId} claim={claim}/>}{claim.resolution_code==="refund_received"&&<SupplierRefundReceipt organizationId={organizationId} claimId={claim.id} currency={claim.currency} requestedAmountMinor={claim.requested_amount_minor} refunds={refunds.filter(refund=>refund.claim_id===claim.id)} accounts={cashAccounts} canManage={canManage} today={today}/>}
    <details className="supplier-claim-history"><summary>Historique du dossier · {history.length} événement(s)</summary>{history.map(item=><div key={item.claim_id+item.created_at+item.event_type}><b>{eventLabel[item.event_type]??item.event_type}</b><small>{date(item.created_at)} · {item.actor_kind==="supplier"?"Fournisseur":item.actor_kind==="system"?"Système":"Organisation"}</small>{item.note&&<p>{item.note}</p>}</div>)}</details>
   </article>;
  })}</div>}
 </section>;
}
