"use client";

import { useActionState } from "react";
import { issueSalesDocumentAction, recordSalesPaymentAction, type DocumentActionState } from "./actions";

const initialState: DocumentActionState = {};
const today = new Date().toISOString().slice(0, 10);

export function IssueDocumentForm({ organizationId, documentId }: { organizationId: string; documentId: string }) {
  const [state, action, pending] = useActionState(issueSalesDocumentAction, initialState);
  return <form action={action} className="inline-action-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={documentId} />
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Émission…" : "Émettre le document"}</button>
  </form>;
}

export function RecordPaymentForm({ organizationId, documentId, currency }: { organizationId: string; documentId: string; currency: string }) {
  const [state, action, pending] = useActionState(recordSalesPaymentAction, initialState);
  return <form action={action} className="payment-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={documentId} />
    <input type="hidden" name="currency" value={currency} />
    <label>Montant reçu ({currency})<input name="amountMinor" type="number" min="1" step="1" required /></label>
    <label>Date du paiement<input name="paymentDate" type="date" defaultValue={today} required /></label>
    <label>Moyen de paiement<select name="method" defaultValue="mobile_money"><option value="mobile_money">Mobile money</option><option value="cash">Espèces</option><option value="bank_transfer">Virement bancaire</option><option value="card">Carte</option><option value="cheque">Chèque</option><option value="other">Autre</option></select></label>
    <label>Référence (facultatif)<input name="reference" maxLength={160} /></label>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer le paiement"}</button>
  </form>;
}
