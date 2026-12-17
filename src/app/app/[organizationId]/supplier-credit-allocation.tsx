"use client";

import { useActionState } from "react";
import { formatMinorAmount } from "@/lib/money";
import { applySupplierCreditNoteAction } from "./expense-actions";

type CreditNote = {
  id: string;
  credit_note_reference: string;
  received_on: string;
  amount_minor: number | string;
  available_minor: string;
};

function AllocationForm({organizationId,expenseId,currency,credit}:{organizationId:string;expenseId:string;currency:string;credit:CreditNote}) {
  const [state,action,pending]=useActionState(applySupplierCreditNoteAction,{});
  return <form action={action} className="expense-inline-action">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="expenseId" value={expenseId}/>
    <input type="hidden" name="creditNoteId" value={credit.id}/>
    <div><strong>{credit.credit_note_reference}</strong><small>Reçu le {credit.received_on} · Disponible : {formatMinorAmount(BigInt(credit.available_minor),currency)}</small></div>
    <label>Montant à affecter ({currency}, unité mineure)<input name="amountMinor" type="number" min="1" max={credit.available_minor} step="1" required/></label>
    {state.error&&<p className="auth-error" role="alert">{state.error}</p>}
    {state.success&&<p className="auth-success" role="status">{state.success}</p>}
    <button className="quiet-button" disabled={pending||BigInt(credit.available_minor)<=0n}>{pending?"Affectation…":"Affecter à cette dépense"}</button>
  </form>;
}

export function SupplierCreditAllocation({organizationId,expenseId,currency,credits,canManage}:{organizationId:string;expenseId:string;currency:string;credits:CreditNote[];canManage:boolean}) {
  if(!canManage||credits.length===0)return null;
  return <section className="workspace-section supplier-credit-allocation">
    <div className="workspace-section-heading"><div><p className="eyebrow">AVOIRS FOURNISSEURS</p><h2>Affecter un avoir au solde</h2></div><span>{credits.length} avoir(s) disponible(s)</span></div>
    <p className="expense-muted">Une affectation réduit la dette fournisseur sans créer de sortie ou d&apos;entrée de trésorerie. Les affectations sont irréversibles et journalisées.</p>
    <div className="expense-list">{credits.map(credit=><article className="expense-card" key={credit.id}>
      <div className="expense-card-head"><div><small>AVOIR FOURNISSEUR · {credit.received_on}</small><h3>{credit.credit_note_reference}</h3></div><strong>{formatMinorAmount(BigInt(credit.available_minor),currency)}</strong></div>
      <AllocationForm organizationId={organizationId} expenseId={expenseId} currency={currency} credit={credit}/>
    </article>)}</div>
  </section>;
}
