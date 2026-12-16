"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { createSalesDocumentAction, type SalesDocumentActionState } from "./actions";

type Line = { description: string; quantity: string; unitPrice: string; taxRate: string };
const initialState: SalesDocumentActionState = {};
export function CreateSalesDocumentForm({ organizationId, contacts, currencyCode, today }: { organizationId: string; contacts: { id: string; display_name: string; kind: string }[]; currencyCode: string; today: string }) {
  const [lines, setLines] = useState<Line[]>([{ description: "", quantity: "1", unitPrice: "0", taxRate: "0" }]);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<SalesDocumentActionState>(initialState);
  const linesPayload = useMemo(() => JSON.stringify(lines.map((line) => ({
    description: line.description,
    quantity: Number(line.quantity),
    unit_price_minor: Number(line.unitPrice),
    tax_rate: Number(line.taxRate),
  }))), [lines]);

  async function saveDocument() {
    const form = formRef.current;
    if (!form) throw new Error("Le formulaire est indisponible.");
    if (!form.reportValidity()) { setState({ error: "Vérifiez les champs obligatoires." }); throw new Error("Vérifiez les champs obligatoires."); }
    const result = await createSalesDocumentAction({}, new FormData(form));
    setState(result);
    if (result.error) throw new Error(result.error);
  }

  function updateLine(index: number, key: keyof Line, value: string) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, [key]: value } : line));
  }

  return (
    <form ref={formRef} className="sales-form" onSubmit={(event) => event.preventDefault()}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="lines" value={linesPayload} />
      <div className="sales-form-grid">
        <label>Client / fournisseur<select name="contactId" defaultValue=""><option value="">Sans contact associé</option>{contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.display_name}</option>)}</select></label>
        <label>Type de document<select name="documentType" defaultValue="invoice"><option value="invoice">Facture</option><option value="quote">Devis</option><option value="proforma">Facture pro forma</option><option value="purchase_order">Bon de commande</option><option value="delivery_note">Bon de livraison</option></select></label>
        <div className="document-number-note"><span className="eyebrow">NUMÉROTATION</span><strong>Automatique et sécurisée</strong><span>Attribuée par l’organisation lors de l’enregistrement.</span></div>
        <label>Date d&apos;émission<input name="issueDate" type="date" defaultValue={today} required /></label>
        <label>Échéance<input name="dueDate" type="date" /></label>
        <label>Devise<select name="currency" defaultValue={currencyCode}><option value="XOF">XOF — FCFA</option><option value="EUR">EUR — Euro</option><option value="USD">USD — Dollar US</option><option value="GBP">GBP — Livre sterling</option><option value="CAD">CAD — Dollar canadien</option><option value="CHF">CHF — Franc suisse</option>{!["XOF", "EUR", "USD", "GBP", "CAD", "CHF"].includes(currencyCode) && <option value={currencyCode}>{currencyCode}</option>}</select></label>
      </div>
      <div className="sales-lines-heading"><div><p className="eyebrow">DÉTAIL DU DOCUMENT</p><h3>Lignes et prestations</h3></div><button type="button" className="add-line-button" onClick={() => setLines((current) => [...current, { description: "", quantity: "1", unitPrice: "0", taxRate: "0" }])}>＋ Ajouter une ligne</button></div>
      <div className="sales-lines">
        {lines.map((line, index) => (
          <div className="sales-line" key={index}>
            <label className="line-description">Désignation<input value={line.description} onChange={(event) => updateLine(index, "description", event.target.value)} placeholder="Prestation, produit…" required maxLength={500} /></label>
            <label>Quantité<input type="number" min="0.001" step="0.001" value={line.quantity} onChange={(event) => updateLine(index, "quantity", event.target.value)} required /></label>
            <label>Prix unitaire (unité mineure)<input type="number" min="0" step="1" value={line.unitPrice} onChange={(event) => updateLine(index, "unitPrice", event.target.value)} required /></label>
            <label>Taxe %<input type="number" min="0" max="100" step="0.001" value={line.taxRate} onChange={(event) => updateLine(index, "taxRate", event.target.value)} required /></label>
            {lines.length > 1 && <button type="button" className="remove-line-button" aria-label={`Supprimer la ligne ${index + 1}`} onClick={() => setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}>×</button>}
          </div>
        ))}
      </div>
      <label className="sales-notes-label">Notes<textarea name="notes" rows={3} maxLength={10000} placeholder="Conditions, précisions ou modalités…" /></label>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <div className="auth-success" role="status"><p>{state.success}</p>{state.documentId && <Link href={`/app/${organizationId}/documents/${state.documentId}`}>Ouvrir le document créé ↗</Link>}</div>}
      <GlassActionButton material="tinted" className="pactora-action-button relative bg-[#6848d8] text-white" resetAfter={2200} pendingLabel="Enregistrement" successLabel="Brouillon enregistré" errorLabel="Réessayer" sweep={{ from: "center", colors: ["#273b9b", "#5b52d6", "#9b85ff", "#e7e3ff"] }} onAction={saveDocument}>Enregistrer le brouillon</GlassActionButton>
    </form>
  );
}
