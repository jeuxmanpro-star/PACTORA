"use client";
import {useActionState} from "react";
import {submitSupplierClaimResponseAction} from "./claim-actions";
export function SupplierClaimResponseForm({token}:{token:string}){
 const [state,action,pending]=useActionState(submitSupplierClaimResponseAction,{});
 return <form action={action} className="supplier-claim-public-form">
  <input type="hidden" name="token" value={token}/>
  <label>Votre position<select name="decision" defaultValue="accept_claim"><option value="accept_claim">Nous acceptons la réclamation</option><option value="contest_claim">Nous contestons la réclamation</option><option value="propose_resolution">Nous proposons une solution</option></select></label>
  <label>Solution proposée<select name="proposedResolution" defaultValue=""><option value="">Choisir si proposition</option><option value="replacement_goods">Remplacement des marchandises</option><option value="supplier_credit_note">Émission d&apos;un avoir fournisseur</option><option value="refund">Remboursement</option><option value="price_correction">Correction du prix</option><option value="written_explanation">Explication écrite</option></select></label>
  <label>Montant proposé (unité monétaire mineure, si pertinent)<input type="number" name="proposedAmountMinor" min="0" step="1"/></label>
  <label>Message et éléments de réponse<textarea name="message" rows={5} maxLength={3000} placeholder="Expliquez votre position et les mesures proposées…"/></label>
  {state.error&&<p className="auth-error" role="alert">{state.error}</p>}
  {state.success&&<p className="auth-success" role="status">{state.success}</p>}
  <button className="primary-button" disabled={pending||!!state.success}>{pending?"Transmission…":"Transmettre la réponse"}</button>
  <small>Votre réponse est horodatée et conservée dans le dossier de réclamation.</small>
 </form>;
}
