"use client";
import { useActionState } from "react";
import { saveSupplierProfileAction,reviewSupplierProfileAction } from "./supplier-profile-actions";
type Profile={category:string|null;website:string|null;contact_person:string|null;payment_terms:string|null;preferred_currency:string|null;delivery_zones:string[];certifications:string[];internal_notes:string|null;status:"pending"|"approved"|"on_hold"}|null;
export function SupplierProfileForm({organizationId,supplierContactId,profile}:{organizationId:string;supplierContactId:string;profile:Profile}){
 const [state,action,pending]=useActionState(saveSupplierProfileAction,{});
 const [review,reviewAction,reviewPending]=useActionState(reviewSupplierProfileAction,{});
 return <details className="contact-management supplier-profile-management">
  <summary>{profile?"Dossier fournisseur":"Compléter le dossier fournisseur"}</summary>
  <form action={action} className="contact-edit-form">
   <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="supplierContactId" value={supplierContactId}/>
   <div className="sales-form-grid">
    <label>Catégorie / secteur<input name="category" defaultValue={profile?.category??""} maxLength={100} placeholder="Transport, fournitures, conseil…"/></label>
    <label>Site web<input name="website" type="url" defaultValue={profile?.website??""} placeholder="https://…"/></label>
    <label>Interlocuteur principal<input name="contactPerson" defaultValue={profile?.contact_person??""} maxLength={180}/></label>
    <label>Devise préférée<input name="preferredCurrency" defaultValue={profile?.preferred_currency??""} maxLength={3} placeholder="XOF"/></label>
    <label>Conditions de paiement<input name="paymentTerms" defaultValue={profile?.payment_terms??""} maxLength={500} placeholder="Ex. 30 jours après facture"/></label>
    <label>Zones de livraison<input name="deliveryZones" defaultValue={profile?.delivery_zones.join(", ")??""} placeholder="Ouagadougou, Bobo-Dioulasso…"/></label>
    <label>Certifications / agréments<input name="certifications" defaultValue={profile?.certifications.join(", ")??""} placeholder="RCCM, IFU, ISO…"/></label>
   </div>
   <label className="contact-notes-label">Notes internes<textarea name="internalNotes" defaultValue={profile?.internal_notes??""} rows={3} maxLength={3000}/></label>
   {state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}
   <button className="quiet-button" disabled={pending}>{pending?"Enregistrement…":"Enregistrer le dossier"}</button>
  </form>
  {profile&&<form action={reviewAction} className="procurement-transition">
   <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="supplierContactId" value={supplierContactId}/>
   <label>Statut du panel<select name="status" defaultValue={profile.status}><option value="pending">En attente de validation</option><option value="approved">Fournisseur approuvé</option><option value="on_hold">Suspendu</option></select></label>
   {review.error&&<p className="auth-error" role="alert">{review.error}</p>}{review.success&&<p className="auth-success" role="status">{review.success}</p>}
   <button className="quiet-button" disabled={reviewPending}>{reviewPending?"Mise à jour…":"Mettre à jour le statut"}</button>
  </form>}
 </details>;
}
