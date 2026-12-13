"use client";

import Link from "next/link";
import { useActionState } from "react";
import { acceptSalesQuoteAction, convertAcceptedQuoteAction, issueSalesDocumentAction, rejectSalesQuoteAction, recordSalesPaymentAction, type DocumentActionState } from "./actions";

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


export function ConvertQuoteForm({ organizationId, documentId }: { organizationId: string; documentId: string }) {
  const [state, action, pending] = useActionState(convertAcceptedQuoteAction, initialState);
  return <form action={action} className="quote-conversion-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={documentId} />
    <label>Date d&apos;émission de la facture<input name="issueDate" type="date" defaultValue={today} required /></label>
    <label>Échéance de paiement<input name="dueDate" type="date" /></label>
    <div className="quote-conversion-submit">
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="auth-success" role="status">{state.success}</p>}
      {state.documentId && <Link href={`/app/${organizationId}/documents/${state.documentId}`}>Ouvrir la facture créée ↗</Link>}
      <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Conversion…" : "Créer la facture brouillon"}</button>
    </div>
  </form>;
}


export function AcceptQuoteForm({ organizationId, documentId }: { organizationId: string; documentId: string }) {
  const [state, action, pending] = useActionState(acceptSalesQuoteAction, initialState);
  return <form action={action} className="inline-action-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={documentId} />
    <p className="auth-copy">Enregistrez ici l&apos;acceptation reçue du client. Cette action ne constitue pas une signature électronique du client.</p>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Validation…" : "Enregistrer l'acceptation du devis"}</button>
  </form>;
}


export function RejectQuoteForm({ organizationId, documentId }: { organizationId: string; documentId: string }) {
  const [state, action, pending] = useActionState(rejectSalesQuoteAction, initialState);
  return <form action={action} className="inline-action-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={documentId} />
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="quiet-button quote-reject-button" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer le refus"}</button>
  </form>;
}
