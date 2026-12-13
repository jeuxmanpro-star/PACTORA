"use client";

import { useRef, useState } from "react";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { archiveContactAction, updateContactAction, type ContactActionState } from "./contact-actions";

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
  const updateFormRef = useRef<HTMLFormElement>(null);
  const archiveFormRef = useRef<HTMLFormElement>(null);
  const [updateState, setUpdateState] = useState<ContactActionState>({});
  const [archiveState, setArchiveState] = useState<ContactActionState>({});

  async function saveChanges() {
    const form = updateFormRef.current;
    if (!form) throw new Error("Le formulaire est indisponible.");
    if (!form.reportValidity()) { setUpdateState({ error: "Vérifiez les champs obligatoires." }); throw new Error("Vérifiez les champs obligatoires."); }
    const result = await updateContactAction({}, new FormData(form));
    setUpdateState(result);
    if (result.error) throw new Error(result.error);
  }

  async function archiveContact() {
    const form = archiveFormRef.current;
    if (!form) throw new Error("La demande d'archivage est indisponible.");
    if (!form.reportValidity()) { setArchiveState({ error: "La demande est invalide." }); throw new Error("La demande est invalide."); }
    const result = await archiveContactAction({}, new FormData(form));
    setArchiveState(result);
    if (result.error) throw new Error(result.error);
  }

  return (
    <details className="contact-management">
      <summary>Gérer</summary>
      <form ref={updateFormRef} className="contact-edit-form" onSubmit={(event) => event.preventDefault()}>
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
        <GlassActionButton
          material="tinted"
          className="pactora-action-button relative bg-[#6848d8] text-white"
          resetAfter={2200}
          pendingLabel="Enregistrement"
          successLabel="Modifications enregistrées"
          errorLabel="Réessayer"
          onAction={saveChanges}
        >
          Enregistrer les modifications
        </GlassActionButton>
      </form>
      <form ref={archiveFormRef} className="contact-archive-form" onSubmit={(event) => event.preventDefault()}>
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="contactId" value={contact.id} />
        <p>L&apos;archivage masque ce contact des nouvelles opérations sans supprimer son historique.</p>
        {archiveState.error && <p className="auth-error" role="alert">{archiveState.error}</p>}
        <GlassActionButton
          material="tinted"
          className="pactora-action-button relative bg-[#343943] text-white"
          resetAfter={2200}
          pendingLabel="Archivage"
          successLabel="Contact archivé"
          errorLabel="Réessayer"
          onAction={archiveContact}
        >
          Archiver ce contact
        </GlassActionButton>
      </form>
    </details>
  );
}
