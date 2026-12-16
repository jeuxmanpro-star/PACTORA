"use client";
import {useActionState} from "react";
import {submitSupplierResponseAction} from "./actions";
export function SupplierResponseForm({token}:{token:string}){
 const [state,action,pending]=useActionState(submitSupplierResponseAction,{});
 return <form action={action} className="supplier-response-form">
  <input type="hidden" name="token" value={token}/>
  <label>Votre décision<select name="decision" defaultValue="accepted"><option value="accepted">J’accepte la commande</option><option value="declined">Je décline la commande</option><option value="change_requested">Je propose une modification</option></select></label>
  <label>Date de livraison proposée (si modification)<input type="date" name="proposedDate"/></label>
  <label>Message au donneur d’ordre<textarea name="message" maxLength={3000} rows={4} placeholder="Précisions, réserves ou informations utiles…"/></label>
  {state.error&&<p className="auth-error" role="alert">{state.error}</p>}
  {state.success&&<p className="auth-success" role="status">{state.success}</p>}
  <button className="primary-button" disabled={pending||!!state.success}>{pending?"Transmission…":"Transmettre ma réponse"}</button>
  <small>La réponse est enregistrée dans l’historique du dossier fournisseur.</small>
 </form>;
}
