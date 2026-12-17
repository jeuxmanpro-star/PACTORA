"use client";

import { useActionState } from "react";
import { updatePersonalDocumentMetadataAction, type PersonalDocumentMetadataState } from "../actions";

const initialState: PersonalDocumentMetadataState = {};
const categories = [
  ["identity","Pièce d’identité"],["education","Études & diplômes"],["employment","Emploi"],
  ["finance","Finances"],["health_admin","Documents administratifs de santé"],
  ["housing","Logement"],["legal","Juridique"],["certificate","Attestations & certificats"],["other","Autre"],
];

export function PersonalDocumentMetadataForm({
  document,
}: {
  document: { id: string; title: string; category: string; description: string | null; expires_on: string | null };
}) {
  const actionForDocument = updatePersonalDocumentMetadataAction.bind(null, document.id);
  const [state, action, pending] = useActionState(actionForDocument, initialState);
  return (
    <form action={action} className="sales-form personal-document-metadata-form">
      <div className="sales-form-grid">
        <label>Nom du document<input name="title" minLength={2} maxLength={160} required defaultValue={document.title} /></label>
        <label>Catégorie<select name="category" defaultValue={document.category}>{categories.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      </div>
      <div className="sales-form-grid">
        <label>Date d’expiration<input name="expiresOn" type="date" defaultValue={document.expires_on ?? ""} /></label>
        <label>Note personnelle<textarea name="description" rows={3} maxLength={2000} defaultValue={document.description ?? ""} /></label>
      </div>
      <p className="workspace-muted">La modification ne remplace aucun fichier et ne change pas l’historique des versions. Les rappels d’expiration obsolètes sont remplacés.</p>
      {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="auth-success" role="status">{state.success}</p> : null}
      <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer les informations"}</button>
    </form>
  );
}