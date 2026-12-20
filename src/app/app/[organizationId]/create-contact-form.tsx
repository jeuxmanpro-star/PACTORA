"use client";

import { useRef, useState } from "react";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { createContactAction, type ContactActionState } from "./contact-actions";

export function CreateContactForm({ organizationId }: { organizationId: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<ContactActionState>({});

  async function saveContact() {
    const form = formRef.current;
    if (!form) throw new Error("Le formulaire est indisponible.");
    if (!form.reportValidity()) { setState({ error: "Vérifiez les champs obligatoires." }); throw new Error("Vérifiez les champs obligatoires."); }
    const result = await createContactAction({}, new FormData(form));
    setState(result);
    if (result.error) throw new Error(result.error);
    form.reset();
  }

  return (
    <form ref={formRef} className="contact-form" onSubmit={(event) => event.preventDefault()}>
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
      <GlassActionButton
        material="tinted"
        className="pactora-action-button relative bg-[#6848d8] text-white"
        resetAfter={2200}
        pendingLabel="Enregistrement"
        successLabel="Contact enregistré"
        errorLabel="Réessayer"
        onAction={saveContact}
      >
        Enregistrer le contact
      </GlassActionButton>
    </form>
  );
}
