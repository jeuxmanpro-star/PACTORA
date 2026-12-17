"use client";

import { useActionState } from "react";
import { formatMinorAmount } from "@/lib/money";
import { recordSupplierCreditNoteCashRefundAction } from "./expense-actions";

type Credit = {
  id: string;
  credit_note_reference: string;
  available_minor: string;
};
type Refund = {
  id: string;
  credit_note_id: string;
  amount_minor: number | string;
  currency: string;
  refund_date: string;
  method: string;
  reference: string | null;
  created_at: string;
};
type Account = { id: string; name: string };

const methodLabels: Record<string,string> = {
  cash:"Espèces",bank_transfer:"Virement bancaire",mobile_money:"Mobile Money",
  card:"Carte",cheque:"Chèque",other:"Autre",
};

function RefundForm({organizationId,credit,currency,today,accounts}:{organizationId:string;credit:Credit;currency:string;today:string;accounts:Account[]}) {
  const [state,action,pending]=useActionState(recordSupplierCreditNoteCashRefundAction,{});
  return <form action={action} className="expense-inline-action supplier-credit-refund-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="creditNoteId" value={credit.id}/>
    <div><strong>{credit.credit_note_reference}</strong><small>Solde remboursable : {formatMinorAmount(BigInt(credit.available_minor),currency)}</small></div>
    <label>Montant remboursé ({currency}, unité mineure)<input name="amountMinor" type="number" min="1" max={credit.available_minor} step="1" required/></label>
    <label>Date de réception<input name="refundDate" type="date" defaultValue={today} required/></label>
    <label>Mode de réception<select name="method" defaultValue="bank_transfer">{Object.entries(methodLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label>Compte crédité<select name="accountId" required defaultValue=""><option value="" disabled>Choisir le compte de réception</option>{accounts.map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
    <label>Référence bancaire / reçu<input name="reference" maxLength={160} placeholder="Référence de transaction"/></label>
    <label>Note<textarea name="notes" rows={2} maxLength={2000}/></label>
    {state.error&&<p className="auth-error" role="alert">{state.error}</p>}
    {state.success&&<p className="auth-success" role="status">{state.success}</p>}
    {accounts.length===0&&<p className="auth-error" role="alert">Créez d’abord un compte de trésorerie dans la devise {currency}.</p>}
    <button className="quiet-button" disabled={pending||accounts.length===0}>{pending?"Enregistrement…":"Enregistrer le remboursement reçu"}</button>
  </form>;
}

export function SupplierCreditCashRefunds({organizationId,currency,today,credits,refunds,accounts,canManage}:{organizationId:string;currency:string;today:string;credits:Credit[];refunds:Refund[];accounts:Account[];canManage:boolean}) {
  const noteReferences=new Map(credits.map(credit=>[credit.id,credit.credit_note_reference]));
  return <section className="workspace-section supplier-credit-cash-refunds">
    <div className="workspace-section-heading"><div><p className="eyebrow">ENTRÉES DE TRÉSORERIE</p><h2>Remboursements fournisseurs reçus</h2></div><span>{refunds.length} opération(s)</span></div>
    <p className="expense-muted">Un remboursement reçu transforme une partie de l’avoir inutilisé en entrée réelle de trésorerie. Il ne constitue pas une affectation à une facture.</p>
    {refunds.length>0&&<div className="expense-list">{refunds.map(refund=><article className="expense-payment-entry" key={refund.id}>
      <div><strong>+ {formatMinorAmount(BigInt(String(refund.amount_minor)),refund.currency)}</strong><span>{noteReferences.get(refund.credit_note_id)??"Avoir fournisseur"} · {refund.refund_date} · {methodLabels[refund.method]??refund.method}</span>{refund.reference&&<small>Référence : {refund.reference}</small>}</div>
      <span className="expense-status expense-status-paid">Encaissé</span>
    </article>)}</div>}
    {canManage&&credits.length>0&&<div className="expense-list">{credits.map(credit=><article className="expense-card" key={credit.id}>
      <div className="expense-card-head"><div><small>AVOIR NON UTILISÉ</small><h3>{credit.credit_note_reference}</h3></div><strong>{formatMinorAmount(BigInt(credit.available_minor),currency)}</strong></div>
      <RefundForm organizationId={organizationId} credit={credit} currency={currency} today={today} accounts={accounts}/>
    </article>)}</div>}
    {refunds.length===0&&credits.length===0&&<div className="workspace-empty"><p>Aucun avoir disponible pour recevoir un remboursement.</p></div>}
  </section>;
}
