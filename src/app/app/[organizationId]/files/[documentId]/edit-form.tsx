"use client";

import { useActionState } from "react";
import { editDocumentAction, type EditDocumentState } from "./edit-action";

const initialState: EditDocumentState = {};
export function EditDocumentForm({ organizationId, document }: { organizationId: string; document: { id: string; title: string; document_type: string; description: string | null } }) {
  const [state, action, pending] = useActionState(editDocumentAction, initialState);
  return <form action={action} className="sales-form document-edit-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={document.id} />
    <div className="sales-form-grid">
      <label>Titre<input name="title" defaultValue={document.title} maxLength={200} required /></label>
      <label>Type<select name="documentType" defaultValue={document.document_type}><option value="quote">Devis</option><option value="invoice">Facture</option><option value="receipt">Reçu</option><option value="contract">Contrat</option><option value="purchase_order">Bon de commande</option><option value="delivery_note">Bon de livraison</option><option value="identity">Pièce d’identité</option><option value="other">Autre</option></select></label>
    </div>
    <label>Description <span className="document-optional">(facultative, 2 000 caractères maximum)</span><textarea name="description" defaultValue={document.description ?? ""} maxLength={2000} rows={4} /></label>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer les modifications"}</button>
  </form>;
}
