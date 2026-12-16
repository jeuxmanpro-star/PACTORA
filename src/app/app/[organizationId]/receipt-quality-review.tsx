"use client";
import {useActionState} from "react";
import {recordGoodsReceiptInspectionAction} from "./procurement-actions";

type Inspection={id:string;receipt_line_id:string;disposition:"accepted"|"rejected";quantity:number|string;reason:string|null;inspected_at:string};
type ReceiptLine={purchase_order_line_id:string;quantity:number|string;description?:string|null};
export function ReceiptQualityReview({organizationId,receiptId,lines,inspections,canManage}:{organizationId:string;receiptId:string;lines:ReceiptLine[];inspections:Inspection[];canManage:boolean}){
 return <section className="procurement-quality-review">
  <strong>Contrôle qualité à réception</strong>
  {lines.map((line)=> <ReceiptLineReview key={line.purchase_order_line_id} organizationId={organizationId} receiptId={receiptId} line={line} inspections={inspections.filter(x=>x.receipt_line_id===line.purchase_order_line_id)} canManage={canManage}/>)}
 </section>;
}
function ReceiptLineReview({organizationId,receiptId,line,inspections,canManage}:{organizationId:string;receiptId:string;line:ReceiptLine;inspections:Inspection[];canManage:boolean}){
 const [state,action,pending]=useActionState(recordGoodsReceiptInspectionAction,{});
 const total=Number(line.quantity);
 const inspected=inspections.reduce((sum,item)=>sum+Number(item.quantity),0);
 const accepted=inspections.filter(x=>x.disposition==="accepted").reduce((sum,item)=>sum+Number(item.quantity),0);
 const rejected=inspections.filter(x=>x.disposition==="rejected").reduce((sum,item)=>sum+Number(item.quantity),0);
 const remaining=Math.max(0,total-inspected);
 return <div className="procurement-quality-line">
  <div><span>{line.description??"Ligne reçue"}</span><small>{accepted.toLocaleString("fr-FR")} acceptée(s) · {rejected.toLocaleString("fr-FR")} rejetée(s) · {remaining.toLocaleString("fr-FR")} à contrôler</small></div>
  {inspections.map(item=><p key={item.id} className="procurement-quality-entry"><b>{item.disposition==="accepted"?"Acceptée":"Rejetée"} · {Number(item.quantity).toLocaleString("fr-FR")}</b>{item.reason&&<span> — {item.reason}</span>}</p>)}
  {canManage&&remaining>0&&<form action={action} className="procurement-quality-form">
   <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="receiptId" value={receiptId}/><input type="hidden" name="receiptLineId" value={line.purchase_order_line_id}/>
   <label>Décision<select name="disposition" defaultValue="accepted"><option value="accepted">Accepter</option><option value="rejected">Rejeter (défaut / dommage)</option></select></label>
   <label>Quantité<input name="quantity" type="number" min="0.001" max={remaining} step="0.001" defaultValue={remaining} required/></label>
   <label>Motif (obligatoire si rejet)<input name="reason" maxLength={1000} placeholder="Ex. Produit endommagé à la livraison"/></label>
   {state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}
   <button className="quiet-button" disabled={pending}>{pending?"Enregistrement…":"Enregistrer le contrôle"}</button>
  </form>}
 </div>;
}
