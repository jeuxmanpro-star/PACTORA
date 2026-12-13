"use client";

import { useActionState } from "react";
import { createContactAction, type ContactActionState } from "./contact-actions";

const initialState: ContactActionState = {};

export function CreateContactForm({ organizationId }: { organizationId: string }) {
  const [state, action, pending] = useActionState(createContactAction, initialState);
  return (
    <form action={action} className="contact-form">
      <input type="hidden" name="organizationId" value={organizationId} />
      <div className="sales-form-grid">
        <label>Type<select name="kind" defaultValue="customer"><option value="customer">Client</option><option value="supplier">Fournisseur</option><option value="both">Client et fournisseur</option></select></label>
        <label>Nom / raison sociale<input name="displayName" minLength={2} maxLength={180} required placeholder="Ex. Entreprise ABC" /></label>
        <label>E-mail<input name="email" type="email" maxLength={254} placeholder="contact@entreprise.com" /></label>
        <label>Téléphone<input name="phone" maxLength={40} placeholder="+226…" /></label>
        <label>Identifiant fiscal<input name="taxIdentifier" maxLength={80} /></label>
        <label>Adresse<input name="address" maxLength={1000} /></label>
      </div>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="auth-success" role="status">{state.success}</p>}
      <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer le contact"}</button>
    </form>
  );
}
