"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { formatMinorAmount } from "@/lib/money";
import { acceptSalesQuoteAction, convertAcceptedQuoteAction, createCreditNoteAction, issueSalesDocumentAction, recordSalesPaymentAction, recordSalesRefundAction, rejectSalesQuoteAction, type DocumentActionState } from "./actions";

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

export function RecordPaymentForm({ organizationId, documentId, currency, accounts }: { organizationId: string; documentId: string; currency: string; accounts: Array<{id:string;name:string}> }) {
  const [state, action, pending] = useActionState(recordSalesPaymentAction, initialState);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [keyReady, setKeyReady] = useState(false);
  const storageKey = `pactora:manual-payment:${organizationId}:${documentId}`;

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(storageKey);
      const key = saved && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved)
        ? saved
        : window.crypto.randomUUID();
      window.sessionStorage.setItem(storageKey, key);
      setIdempotencyKey(key);
    } catch {
      setIdempotencyKey(window.crypto.randomUUID());
    }
    setKeyReady(true);
  }, [storageKey]);

  useEffect(() => {
    if (!state.paymentId || !keyReady) return;
    const nextKey = window.crypto.randomUUID();
    setIdempotencyKey(nextKey);
    try { window.sessionStorage.setItem(storageKey, nextKey); } catch { /* The in-memory key still protects this mounted form. */ }
  }, [state.paymentId, keyReady, storageKey]);

  return <form action={action} className="payment-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={documentId} />
    <input type="hidden" name="currency" value={currency} />
    <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
    <label>Montant reçu ({currency})<input name="amountMinor" type="number" min="1" step="1" required /></label>
    <label>Compte crédité<select name="accountId" required defaultValue=""><option value="" disabled>Choisir le compte destinataire</option>{accounts.map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
    <label>Date du paiement<input name="paymentDate" type="date" defaultValue={today} required /></label>
    <label>Moyen de paiement<select name="method" defaultValue="mobile_money"><option value="mobile_money">Mobile money</option><option value="cash">Espèces</option><option value="bank_transfer">Virement bancaire</option><option value="card">Carte</option><option value="cheque">Chèque</option><option value="other">Autre</option></select></label>
    <label>Référence (facultatif)<input name="reference" maxLength={160} /></label>
    {accounts.length===0 && <p className="auth-error" role="alert">Créez d’abord un compte de trésorerie dans le module Trésorerie.</p>}
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="sales-submit" type="submit" disabled={pending || accounts.length===0 || !keyReady || !idempotencyKey}>{pending ? "Enregistrement…" : "Enregistrer le paiement"}</button>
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


type CreditNoteLineDraft = { description: string; quantity: string; unitPriceMinor: string; taxRate: string };

export function CreateCreditNoteForm({ organizationId, invoiceId }: { organizationId: string; invoiceId: string }) {
  const [state, action, pending] = useActionState(createCreditNoteAction, initialState);
  const [lines, setLines] = useState<CreditNoteLineDraft[]>([
    { description: "", quantity: "1", unitPriceMinor: "", taxRate: "0" },
  ]);
  const serialized = JSON.stringify(lines.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unitPriceMinor: line.unitPriceMinor,
    taxRate: line.taxRate,
  })));
  function updateLine(index: number, key: keyof CreditNoteLineDraft, value: string) {
    setLines((current) => current.map((line, i) => i === index ? { ...line, [key]: value } : line));
  }

  return <form action={action} className="payment-form credit-note-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="invoiceId" value={invoiceId} />
    <input type="hidden" name="lines" value={serialized} />
    <label>Date de l&apos;avoir<input name="issueDate" type="date" defaultValue={today} required /></label>
    <div className="credit-note-lines">
      {lines.map((line, index) => <fieldset className="credit-note-line" key={index}>
        <legend>Ligne {index + 1}</legend>
        <label>Description<input value={line.description} onChange={(event) => updateLine(index, "description", event.target.value)} maxLength={500} required /></label>
        <div className="credit-note-line-grid">
          <label>Quantité<input type="number" min="0.001" max="1000000" step="0.001" value={line.quantity} onChange={(event) => updateLine(index, "quantity", event.target.value)} required /></label>
          <label>Prix unitaire (unité mineure)<input type="number" min="0" max={Number.MAX_SAFE_INTEGER} step="1" value={line.unitPriceMinor} onChange={(event) => updateLine(index, "unitPriceMinor", event.target.value)} required /></label>
          <label>Taxe (%)<input type="number" min="0" max="100" step="0.001" value={line.taxRate} onChange={(event) => updateLine(index, "taxRate", event.target.value)} required /></label>
        </div>
        {lines.length > 1 && <button className="quiet-button" type="button" onClick={() => setLines((current) => current.filter((_, i) => i !== index))}>Supprimer cette ligne</button>}
      </fieldset>)}
    </div>
    <button className="quiet-button" type="button" disabled={lines.length >= 100} onClick={() => setLines((current) => [...current, { description: "", quantity: "1", unitPriceMinor: "", taxRate: "0" }])}>+ Ajouter une ligne</button>
    <label>Motif / notes (facultatif)<textarea name="notes" rows={3} maxLength={10000} /></label>
    <p className="auth-copy">L&apos;avoir est créé en brouillon. Son montant est réservé sur la facture ; il ne réduit le solde commercial qu&apos;après émission.</p>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    {state.documentId && <Link href={`/app/${organizationId}/documents/${state.documentId}`}>Ouvrir l&apos;avoir brouillon ↗</Link>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Création…" : "Créer l&apos;avoir brouillon"}</button>
  </form>;
}

export function RecordRefundForm({ organizationId, invoiceId, currency, availableMinor, creditNotes, accounts }: {
  organizationId: string;
  invoiceId: string;
  currency: string;
  availableMinor: string;
  creditNotes: Array<{ id: string; document_number: string; remaining_minor: string }>;
  accounts: Array<{id:string;name:string}>;
}) {
  const [state, action, pending] = useActionState(recordSalesRefundAction, initialState);
  const maxAmount = Number(availableMinor);
  return <form action={action} className="payment-form refund-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="invoiceId" value={invoiceId} />
    <label>Montant remboursé (unité mineure de {currency})<input name="amountMinor" type="number" min="1" max={maxAmount} step="1" required /></label>
    <label>Compte débité<select name="accountId" required defaultValue=""><option value="" disabled>Choisir le compte de sortie</option>{accounts.map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
    <label>Date du remboursement<input name="refundDate" type="date" defaultValue={today} required /></label>
    <label>Moyen de remboursement<select name="method" defaultValue="mobile_money"><option value="mobile_money">Mobile money</option><option value="cash">Espèces</option><option value="bank_transfer">Virement bancaire</option><option value="card">Carte</option><option value="cheque">Chèque</option><option value="other">Autre</option></select></label>
    <label>Avoir associé (facultatif)<select name="creditNoteId" defaultValue=""><option value="">Aucun avoir associé</option>{creditNotes.filter((note) => Number(note.remaining_minor) > 0).map((note) => <option value={note.id} key={note.id}>{note.document_number} · disponible {formatMinorAmount(BigInt(note.remaining_minor), currency)}</option>)}</select></label>
    <label>Référence (facultatif)<input name="reference" maxLength={160} /></label>
    <label>Notes (facultatif)<textarea name="notes" rows={2} maxLength={2000} /></label>
    <p className="auth-copy">Plafond de remboursement lié aux encaissements : {formatMinorAmount(BigInt(availableMinor), currency)}. Le serveur revérifie ce plafond au moment de l&apos;enregistrement.</p>
    {accounts.length===0 && <p className="auth-error" role="alert">Créez d’abord un compte de trésorerie dans le module Trésorerie.</p>}
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="sales-submit" type="submit" disabled={pending || maxAmount <= 0 || accounts.length===0}>{pending ? "Enregistrement…" : "Enregistrer le remboursement"}</button>
  </form>;
}
