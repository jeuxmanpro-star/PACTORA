"use client";
import {useActionState} from "react";
import {reviewInstitutionalEvidenceAction,type TrustReviewState} from "./review-actions";
const initial:TrustReviewState={};
const choices=[{value:"under_review",label:"Commencer l’examen"},{value:"accepted",label:"Accepter et sceller"},
 {value:"rejected",label:"Refuser"},{value:"replacement_requested",label:"Demander un remplacement"},{value:"expired",label:"Marquer comme expirée"}];
export function TrustReviewForm({documentId,versionId,status}:{documentId:string;versionId:string;status:string}){
 const [state,action,pending]=useActionState(reviewInstitutionalEvidenceAction,initial);
 const allowed=status==="uploaded"||status==="replacement_requested"?choices.filter(x=>x.value==="under_review"):
  status==="under_review"?choices.filter(x=>["accepted","rejected","replacement_requested"].includes(x.value)):
  status==="accepted"?choices.filter(x=>x.value==="expired"):[];
 if(!allowed.length)return <p className="field-hint">Aucune transition disponible pour cet état.</p>;
 return <form action={action} className="sales-form" style={{marginTop:"1rem"}}>
  <input type="hidden" name="documentId" value={documentId}/><input type="hidden" name="versionId" value={versionId}/>
  <label>Décision<select name="decision" defaultValue={allowed[0].value}>{allowed.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
  <label>Code de motif<input name="reasonCode" maxLength={80} placeholder="ex. document_illisible"/></label>
  <label>Message (obligatoire en cas de refus/remplacement)<textarea name="message" rows={3} maxLength={1200} placeholder="Précisez les éléments à corriger ou à fournir."/></label>
  <label>Date d’expiration (pour une acceptation)<input name="expiresAt" type="date"/></label>
  {state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}
  {state.vaultId&&<div className="file-card"><div><strong>Instantané institutionnel scellé</strong><p>{state.vaultId}</p><code>{state.vaultSha256}</code></div></div>}
  <button className="sales-submit" type="submit" disabled={pending}>{pending?"Enregistrement sécurisé…":"Enregistrer la décision"}</button>
 </form>;
}
