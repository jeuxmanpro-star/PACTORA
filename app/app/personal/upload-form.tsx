"use client";

import Link from "next/link";
import { useActionState } from "react";
import { uploadPersonalDocumentAction, type PersonalDocumentActionState } from "./actions";

const initialState: PersonalDocumentActionState = {};
const categories = [
  ["identity","Pièce d’identité"],["education","Études & diplômes"],["employment","Emploi"],["finance","Finances"],
  ["health_admin","Documents administratifs de santé"],["housing","Logement"],["legal","Juridique"],
  ["certificate","Attestations & certificats"],["other","Autre"],
];

export function PersonalDocumentUploadForm() {
  const [state, action, pending] = useActionState(uploadPersonalDocumentAction, initialState);
  return <form action={action} className="sales-form" encType="multipart/form-data">
    <div className="sales-form-grid">
      <label>Nom du document<input name="title" minLength={2} maxLength={160} required placeholder="Ex. Diplôme du baccalauréat" /></label>
      <label>Catégorie<select name="category" defaultValue="other">{categories.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    </div>
    <div className="sales-form-grid">
      <label>Date d’expiration (facultatif)<input name="expiresOn" type="date" /></label>
      <label>Fichier privé<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.pptx,.txt" required /></label>
    </div>
    <label>Note personnelle (facultatif)<textarea name="description" rows={2} maxLength={2000} placeholder="Informations utiles sur ce document…" /></label>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <div className="auth-success" role="status"><p>{state.success}</p>{state.documentId && <Link href={`/app/personal/${state.documentId}`}>Ouvrir le document ↗</Link>}</div>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Enregistrement sécurisé…" : "Ajouter à mon coffre personnel"}</button>
  </form>;
}
