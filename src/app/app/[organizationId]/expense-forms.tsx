"use client";

import Link from "next/link";
import { useActionState, useMemo, useState, type FormEvent } from "react";
import { currencyFractionDigits } from "@/lib/money";
import { approveExpenseAction, createExpenseAction, recordExpensePaymentAction } from "./expense-actions";

const categories = [
  ["rent", "Loyer"], ["utilities", "Eau et électricité"], ["payroll", "Personnel"],
  ["transport", "Transport"], ["supplies", "Fournitures"], ["equipment", "Équipements"],
  ["marketing", "Marketing"], ["telecom", "Télécommunications"], ["taxes", "Impôts et taxes"],
  ["insurance", "Assurances"], ["maintenance", "Maintenance"],
  ["professional_services", "Services professionnels"], ["bank_fees", "Frais bancaires"], ["other", "Autres"],
] as const;
const methods = [["cash","Espèces"],["bank_transfer","Virement bancaire"],["mobile_money","Mobile money"],["card","Carte"],["cheque","Chèque"],["other","Autre"]] as const;
type Line = { description: string; quantity: string; unitPrice: string; taxRate: string };
type ExpenseFormInitialValues = {
  description?: string;
  issueDate?: string;
  category?: string;
  supplierContactId?: string;
  notes?: string;
  lines?: Line[];
};

function toMinor(value: string, digits: number): number | null {
  const normalized = value.trim().replace(",", ".");
  const pattern = digits === 0 ? /^\d+$/ : new RegExp("^\\d+(?:\\.\\d{1," + digits + "})?$");
  if (!pattern.test(normalized)) return null;
  const parts = normalized.split(".");
  const whole = parts[0];
  const fraction = parts[1] ?? "";
  const amount = BigInt(whole) * (10n ** BigInt(digits)) + BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0");
  return amount >= 0n && amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
}

export function ExpenseCreateForm({ organizationId, currency, today, suppliers, initialValues }: {
  organizationId: string;
  currency: string;
  today: string;
  suppliers: { id: string; display_name: string }[];
  initialValues?: ExpenseFormInitialValues;
}) {
  const digits = currencyFractionDigits(currency);
  const [lines, setLines] = useState<Line[]>(() => initialValues?.lines?.length
    ? initialValues.lines
    : [{ description: "", quantity: "1", unitPrice: "", taxRate: "0" }]);
  const [error, setError] = useState("");
  const [state, action, pending] = useActionState(createExpenseAction, {});
  const serialized = useMemo(() => JSON.stringify(lines.map((line) => ({
    description: line.description, quantity: Number(line.quantity),
    unit_price_minor: toMinor(line.unitPrice, digits), tax_rate: Number(line.taxRate),
  }))), [lines, digits]);
  function update(index: number, patch: Partial<Line>) {
    setLines(current => current.map((line, i) => i === index ? { ...line, ...patch } : line));
  }
  function validate(event: FormEvent<HTMLFormElement>) {
    if (lines.some(line => !line.description.trim() || !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0 || toMinor(line.unitPrice, digits) === null || !Number.isFinite(Number(line.taxRate)) || Number(line.taxRate) < 0 || Number(line.taxRate) > 100)) {
      event.preventDefault(); setError("Vérifiez chaque ligne : description, quantité, prix et taxe (0 à 100 %)."); return;
    }
    setError("");
  }
  return <form action={action} onSubmit={validate} className="expense-form">
    <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="currency" value={currency}/><input type="hidden" name="lines" value={serialized}/>
    <div className="expense-form-grid">
      <label>Intitulé de la dépense<input name="description" defaultValue={initialValues?.description ?? ""} required minLength={2} maxLength={240} placeholder="Ex. Achat de fournitures de bureau"/></label>
      <label>Catégorie<select name="category" defaultValue={initialValues?.category ?? "supplies"}>{categories.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Fournisseur (facultatif)<select name="supplierContactId" defaultValue={initialValues?.supplierContactId ?? ""}><option value="">Aucun fournisseur lié</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.display_name}</option>)}</select></label>
      <label>Date de dépense<input type="date" name="issueDate" defaultValue={initialValues?.issueDate ?? today} required/></label>
      <label>Échéance (facultatif)<input type="date" name="dueDate"/></label>
      <label>Devise<input value={currency} readOnly aria-label="Devise de l'organisation"/></label>
    </div>
    <div className="expense-lines-heading"><div><small>DÉTAIL DE LA DÉPENSE</small><h3>Lignes et taxes</h3></div><button type="button" className="quiet-button" disabled={lines.length>=100} onClick={()=>setLines(current=>[...current,{description:"",quantity:"1",unitPrice:"",taxRate:"0"}])}>+ Ajouter une ligne</button></div>
    <div className="expense-lines">{lines.map((line,index)=><div className="expense-line" key={index}>
      <label>Description<input value={line.description} onChange={e=>update(index,{description:e.target.value})} maxLength={500} required/></label>
      <label>Quantité<input type="number" min="0.001" max="1000000" step="0.001" value={line.quantity} onChange={e=>update(index,{quantity:e.target.value})} required/></label>
      <label>Prix unitaire ({currency})<input type="number" min="0" step={digits===0?"1":"0."+("0".repeat(Math.max(0,digits-1)))+"1"} value={line.unitPrice} onChange={e=>update(index,{unitPrice:e.target.value})} required/></label>
      <label>Taxe (%)<input type="number" min="0" max="100" step="0.001" value={line.taxRate} onChange={e=>update(index,{taxRate:e.target.value})}/></label>
      <button type="button" className="expense-remove" disabled={lines.length===1} aria-label={"Supprimer la ligne "+(index+1)} onClick={()=>setLines(current=>current.filter((_,i)=>i!==index))}>×</button>
    </div>)}</div>
    <label className="expense-notes">Notes<textarea name="notes" defaultValue={initialValues?.notes ?? ""} maxLength={5000} rows={3} placeholder="Référence interne, contexte ou observations…"/></label>
    {error&&<p className="auth-error" role="alert">{error}</p>}{state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}{state.expenseId&&<> · <Link href={"/app/"+organizationId+"/expenses/"+state.expenseId}>Ouvrir la dépense</Link></>}</p>}
    <button className="expense-submit" type="submit" disabled={pending}>{pending?"Enregistrement…":"Enregistrer la dépense"}</button>
  </form>;
}

export function ExpenseApprovalForm({organizationId,expenseId}:{organizationId:string;expenseId:string}) {
  const [state,action,pending]=useActionState(approveExpenseAction,{});
  return <form action={action} className="expense-inline-action"><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="expenseId" value={expenseId}/>{state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}<p className="expense-muted">Contrôle à deux personnes : le créateur du brouillon ne peut pas approuver sa propre dépense.</p><button className="expense-submit" disabled={pending}>{pending?"Validation…":"Approuver la dépense"}</button></form>;
}

export function ExpensePaymentForm({organizationId,expenseId,currency,today,accounts}:{organizationId:string;expenseId:string;currency:string;today:string;accounts:{id:string;name:string}[]}) {
  const digits=currencyFractionDigits(currency);
  const [amount,setAmount]=useState("");
  const [state,action,pending]=useActionState(recordExpensePaymentAction,{});
  const minor=toMinor(amount,digits);
  return <form action={action} className="expense-payment-form">
    <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="expenseId" value={expenseId}/><input type="hidden" name="amountMinor" value={minor??""}/>
    <label>Montant ({currency})<input type="number" min="0" step={digits===0?"1":"0."+("0".repeat(Math.max(0,digits-1)))+"1"} value={amount} onChange={e=>setAmount(e.target.value)} required/></label>
    <label>Date du paiement<input type="date" name="paymentDate" defaultValue={today} required/></label>
    <label>Mode<select name="method" defaultValue="bank_transfer">{methods.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label>Compte débité<select name="accountId" required defaultValue=""><option value="" disabled>Choisir le compte de sortie</option>{accounts.map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
    <label>Référence<input name="reference" maxLength={160} placeholder="N° de transaction"/></label>
    <label className="expense-notes">Note<textarea name="notes" rows={2} maxLength={2000}/></label>
    {accounts.length===0&&<p className="auth-error" role="alert">Créez d’abord un compte de trésorerie pour affecter ce décaissement.</p>}{state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}
    <button className="expense-submit" disabled={pending||minor===null||minor<=0||accounts.length===0}>{pending?"Enregistrement…":"Enregistrer le décaissement"}</button>
  </form>;
}
