"use client";

import { useActionState } from "react";
import { archiveContactAction, updateContactAction } from "./contact-actions";

type Contact = {
  id: string;
  display_name: string;
  kind: "customer" | "supplier" | "both";
  email: string | null;
  phone: string | null;
  tax_identifier: string | null;
  address: string | null;
  notes: string | null;
};

export function ContactManagementForms({ organizationId, contact }: { organizationId: string; contact: Contact }) {
  const [updateState, updateAction, updatePending] = useActionState(updateContactAction, {});
  const [archiveState, archiveAction, archivePending] = useActionState(archiveContactAction, {});

  return (
    <details className="contact-management">
      <summary>Gérer</summary>
      <form action={updateAction} className="contact-edit-form">
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="contactId" value={contact.id} />
        <div className="sales-form-grid">
          <label>Type<select name="kind" defaultValue={contact.kind}><option value="customer">Client</option><option value="supplier">Fournisseur</option><option value="both">Client et fournisseur</option></select></label>
          <label>Nom / raison sociale<input name="displayName" defaultValue={contact.display_name} minLength={2} maxLength={180} required /></label>
          <label>E-mail<input name="email" type="email" defaultValue={contact.email ?? ""} maxLength={254} /></label>
          <label>Téléphone<input name="phone" defaultValue={contact.phone ?? ""} maxLength={40} /></label>
          <label>Identifiant fiscal<input name="taxIdentifier" defaultValue={contact.tax_identifier ?? ""} maxLength={80} /></label>
          <label>Adresse<input name="address" defaultValue={contact.address ?? ""} maxLength={1000} /></label>
        </div>
        <label className="contact-notes-label">Notes<textarea name="notes" defaultValue={contact.notes ?? ""} maxLength={5000} rows={3} /></label>
        {updateState.error && <p className="auth-error" role="alert">{updateState.error}</p>}
        {updateState.success && <p className="auth-success" role="status">{updateState.success}</p>}
        <button className="sales-submit" type="submit" disabled={updatePending}>{updatePending ? "Enregistrement…" : "Enregistrer les modifications"}</button>
      </form>
      <form action={archiveAction} className="contact-archive-form">
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="contactId" value={contact.id} />
        <p>L&apos;archivage masque ce contact des nouvelles opérations sans supprimer son historique.</p>
        {archiveState.error && <p className="auth-error" role="alert">{archiveState.error}</p>}
        <button className="contact-archive-button" type="submit" disabled={archivePending}>{archivePending ? "Archivage…" : "Archiver ce contact"}</button>
      </form>
    </details>
  );
}
