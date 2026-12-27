"use client";
import {useActionState} from "react";
import {reviewSupplierResponseAction} from "./supplier-portal-actions";

type ReviewState={error?:string;success?:string};
export function SupplierResponseReview({organizationId,purchaseOrderId,responseId,review}:{organizationId:string;purchaseOrderId:string;responseId:string;review?:{status:string;note:string|null;reviewed_at:string}|null}){
 const [state,action,pending]=useActionState(reviewSupplierResponseAction,{});
 const label=review?.status==="acknowledged"?"Pris en compte":review?.status==="follow_up_required"?"Suivi requis":review?.status==="closed"?"Clôturé":null;
 return <section className="supplier-response-review">
  {review&&<div className="supplier-response-review-current"><strong>Traitement actuel : {label??review.status}</strong><small>{new Date(review.reviewed_at).toLocaleString("fr-FR")}</small>{review.note&&<p>{review.note}</p>}</div>}
  <details>
   <summary>{review?"Ajouter une nouvelle décision":"Traiter cette réponse"}</summary>
   <form action={action}>
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="purchaseOrderId" value={purchaseOrderId}/>
    <input type="hidden" name="responseId" value={responseId}/>
    <label>Décision interne
     <select name="reviewStatus" defaultValue="acknowledged">
      <option value="acknowledged">Prise en compte</option>
      <option value="follow_up_required">Suivi nécessaire</option>
      <option value="closed">Dossier fournisseur clôturé</option>
     </select>
    </label>
    <label>Note interne (obligatoire pour un suivi)
     <textarea name="note" rows={3} maxLength={1000} placeholder="Consigne de suivi, justification ou prochaine étape…"/>
    </label>
    {state.error&&<p className="auth-error" role="alert">{state.error}</p>}
    {state.success&&<p className="auth-success" role="status">{state.success}</p>}
    <button className="secondary-button" disabled={pending}>{pending?"Enregistrement…":"Enregistrer la décision"}</button>
   </form>
  </details>
 </section>;
}
