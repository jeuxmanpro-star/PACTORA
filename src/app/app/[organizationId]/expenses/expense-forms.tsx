"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { formatMinorAmount } from "@/lib/money";
import { approveExpenseAction, createExpenseAction, recordExpensePaymentAction, type ExpenseActionState } from "./actions";

const initialState: ExpenseActionState = {};
const today = new Date().toISOString().slice(0, 10);
type DraftLine = { description: string; quantity: string; unitPriceMinor: string; taxRate: string };

const categories = [
  ["rent","Loyer"],["utilities","Eau et électricité"],["payroll","Salaires"],["transport","Transport"],
  ["supplies","Fournitures"],["equipment","Équipement"],["marketing","Marketing"],["telecom","Télécommunications"],
  ["taxes","Taxes et impôts"],["insurance","Assurance"],["maintenance","Maintenance"],
  ["professional_services","Prestations professionnelles"],["other","Autre"],
];

export function CreateExpenseForm({ organizationId, currency, suppliers }: {
  organizationId: string;
  currency: string;
  suppliers: Array<{ id: string; display_name: string }>;
}) {
  const [state, action, pending] = useActionState(createExpenseAction, initialState);
  const [lines, setLines] = useState<DraftLine[]>([{ description: "", quantity: "1", unitPriceMinor: "", taxRate: "0" }]);
  const serialized = JSON.stringify(lines.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unitPriceMinor: line.unitPriceMinor,
    taxRate: line.taxRate,
  })));
  const estimatedTotal = lines.reduce((sum, line) => {
    const quantity = Number(line.quantity);
    const price = Number(line.unitPriceMinor);
    const tax = Number(line.taxRate);
    if (!Number.isFinite(quantity) || !Number.isFinite(price) || !Number.isFinite(tax) || quantity <= 0 || price < 0 || tax < 0) return sum;
    return sum + Math.round(quantity * price) + Math.round(Math.round(quantity * price) * tax / 100);
  }, 0);
  function updateLine(index: number, key: keyof DraftLine, value: string) {
    setLines((current) => current.map((line, i) => i === index ? { ...line, [key]: value } : line));
  }

  return <form action={action} className="expense-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="currency" value={currency} />
    <input type="hidden" name="lines" value={serialized} />
    <div className="expense-form-grid">
      <label>Intitulé de la dépense<input name="description" minLength={2} maxLength={240} placeholder="Ex. Achat de fournitures de bureau" required /></label>
      <label>Catégorie<select name="category" defaultValue="supplies">{categories.map(([value,label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      <label>Fournisseur (facultatif)<select name="supplierContactId" defaultValue=""><option value="">Aucun fournisseur lié</option>{suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.display_name}</option>)}</select></label>
      <label>Date de dépense<input name="issueDate" type="date" defaultValue={today} required /></label>
      <label>Date d&apos;échéance (facultatif)<input name="dueDate" type="date" /></label>
      <label>Devise<input value={currency} readOnly aria-label="Devise de l'organisation" /></label>
    </div>
    <div className="expense-lines-heading"><div><p className="eyebrow">DÉTAIL FINANCIER</p><h3>Lignes de dépense</h3></div><span>{lines.length} ligne(s)</span></div>
    <div className="expense-lines">
      {lines.map((line,index) => <fieldset className="expense-line" key={index}>
        <legend>Ligne {index + 1}</legend>
        <label>Description<input value={line.description} onChange={(event) => updateLine(index,"description",event.target.value)} maxLength={500} required /></label>
        <div className="expense-line-numbers">
          <label>Quantité<input type="number" min="0.001" max="1000000" step="0.001" value={line.quantity} onChange={(event) => updateLine(index,"quantity",event.target.value)} required /></label>
          <label>Prix unitaire · unité mineure<input type="number" min="0" max={Number.MAX_SAFE_INTEGER} step="1" value={line.unitPriceMinor} onChange={(event) => updateLine(index,"unitPriceMinor",event.target.value)} required /></label>
          <label>Taxe (%)<input type="number" min="0" max="100" step="0.001" value={line.taxRate} onChange={(event) => updateLine(index,"taxRate",event.target.value)} required /></label>
        </div>
        {lines.length > 1 && <button type="button" className="quiet-button" onClick={() => setLines((current) => current.filter((_,i) => i !== index))}>Retirer la ligne</button>}
      </fieldset>)}
    </div>
    <button type="button" className="quiet-button expense-add-line" disabled={lines.length >= 100} onClick={() => setLines((current) => [...current,{description:"",quantity:"1",unitPriceMinor:"",taxRate:"0"}])}>+ Ajouter une ligne</button>
    <label className="expense-notes-label">Notes internes (facultatif)<textarea name="notes" rows={3} maxLength={5000} placeholder="Contexte, référence du reçu, informations utiles…" /></label>
    <div className="expense-estimate"><span>Estimation indicative · recalculée par la base</span><strong>{formatMinorAmount(String(Math.max(0,Math.round(estimatedTotal))),currency)}</strong></div>
    <p className="expense-form-hint">Les montants unitaires sont saisis dans l&apos;unité mineure de la devise (FCFA pour XOF, centimes pour EUR/USD). Le total définitif est calculé par la base de données. La dépense sera créée en brouillon.</p>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    {state.expenseId && <Link className="expense-created-link" href={"/app/" + organizationId + "/expenses/" + state.expenseId}>Ouvrir la dépense créée ↗</Link>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer le brouillon"}</button>
  </form>;
}

export function ApproveExpenseForm({ organizationId, expenseId }: { organizationId: string; expenseId: string }) {
  const [state, action, pending] = useActionState(approveExpenseAction, initialState);
  return <form action={action} className="expense-inline-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="expenseId" value={expenseId} />
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Approbation…" : "Approuver la dépense"}</button>
  </form>;
}

export function RecordExpensePaymentForm({ organizationId, expenseId, currency, accounts }: { organizationId: string; expenseId: string; currency: string; accounts: Array<{ id: string; name: string; account_type: string }> }) {
  const [state, action, pending] = useActionState(recordExpensePaymentAction, initialState);
  return <form action={action} className="expense-payment-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="expenseId" value={expenseId} />
    <label>Montant décaissé · unité mineure<input name="amountMinor" type="number" min="1" max={Number.MAX_SAFE_INTEGER} step="1" required /></label>
    <label>Date du décaissement<input name="paymentDate" type="date" defaultValue={today} required /></label>
    <label>Compte de trésorerie<select name="cashAccountId" defaultValue={accounts[0]?.id ?? ""} required>{accounts.map((account) => <option value={account.id} key={account.id}>{account.name} · {account.account_type === "cash" ? "Espèces" : account.account_type === "bank" ? "Banque" : account.account_type === "mobile_money" ? "Mobile Money" : account.account_type === "card_clearing" ? "Carte" : "Autre"}</option>)}</select></label>
    <label>Moyen de paiement<select name="method" defaultValue="mobile_money"><option value="mobile_money">Mobile Money</option><option value="cash">Espèces</option><option value="bank_transfer">Virement bancaire</option><option value="card">Carte</option><option value="cheque">Chèque</option><option value="other">Autre</option></select></label>
    <label>Référence (facultatif)<input name="reference" maxLength={160} /></label>
    <label className="expense-payment-notes">Notes (facultatif)<input name="notes" maxLength={2000} /></label>
    <p className="expense-form-hint">Devise : {currency}. Les décaissements sont irréversibles dans le journal : une correction doit être tracée séparément.</p>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer le décaissement"}</button>
  </form>;
}
