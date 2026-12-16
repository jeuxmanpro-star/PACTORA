"use client";

import { useActionState } from "react";
import { linkPrivateFileToSalesDocumentAction, type SalesDocumentFileLinkState } from "./sales-document-file-actions";

const initialState: SalesDocumentFileLinkState = {};

export function SalesDocumentFileLinkForm({
  organizationId,
  documentId,
  salesDocuments,
}: {
  organizationId: string;
  documentId: string;
  salesDocuments: Array<{ id: string; document_number: string; document_type: string; status: string }>;
}) {
  const [state, action, pending] = useActionState(linkPrivateFileToSalesDocumentAction, initialState);
  if (!salesDocuments.length) return <p className="workspace-empty">Aucun devis, facture ou autre document commercial disponible pour ce rattachement.</p>;
  return <form action={action} className="workspace-create">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={documentId} />
    <label>Document commercial
      <select name="salesDocumentId" required defaultValue="">
        <option value="" disabled>Choisir une facture, un devis…</option>
        {salesDocuments.map((item) => <option key={item.id} value={item.id}>{item.document_number} · {item.document_type.replaceAll("_", " ")} · {item.status}</option>)}
      </select>
    </label>
    <label>Nature du rattachement
      <select name="relationType" defaultValue="supporting">
        <option value="supporting">Pièce justificative</option>
        <option value="signed_copy">Copie signée</option>
        <option value="delivery_proof">Preuve de livraison</option>
        <option value="customer_attachment">Pièce transmise au client</option>
        <option value="other">Autre</option>
      </select>
    </label>
    <label>Libellé
      <input name="label" minLength={2} maxLength={160} required placeholder="Ex. Bon de livraison signé" />
    </label>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Rattachement…" : "Rattacher le fichier"}</button>
  </form>;
}
