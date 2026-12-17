"use client";
import {useActionState} from "react";
import {formatMinorAmount} from "@/lib/money";
import {recordSupplierRefundAction} from "./procurement-actions";

type Account={id:string;name:string;currency:string};
type Refund={id:string;amount_minor:number|string;currency:string;received_on:string;method:string;reference:string};
const methods:Record<string,string>={cash:"Espèces",bank_transfer:"Virement bancaire",mobile_money:"Mobile Money",card:"Carte",cheque:"Chèque",other:"Autre"};
function RefundForm({organizationId,claimId,currency,availableMinor,accounts,today}:{organizationId:string;claimId:string;currency:string;availableMinor:string;accounts:Account[];today:string}){
 const [state,action,pending]=useActionState(recordSupplierRefundAction,{});
 const eligible=accounts.filter(account=>account.currency===currency);
 if(BigInt(availableMinor)<=0n)return <p className="expense-muted">Le montant autorisé de ce dossier a été entièrement remboursé.</p>;
 if(eligible.length===0)return <p className="auth-error">Aucun compte de trésorerie actif en {currency} ne peut recevoir ce remboursement.</p>;
 return <form action={action} className="supplier-refund-form">
  <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="claimId" value={claimId}/>
  <div className="supplier-refund-grid">
   <label>Compte de réception<select name="accountId" required defaultValue=""><option value="" disabled>Choisir un compte</option>{eligible.map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
   <label>Montant reçu ({currency}, unité mineure)<input name="amountMinor" type="number" min="1" max={availableMinor} step="1" required/></label>
   <label>Date de réception<input name="receivedOn" type="date" defaultValue={today} required/></label>
   <label>Mode de réception<select name="method" defaultValue="bank_transfer"><option value="cash">Espèces</option><option value="bank_transfer">Virement bancaire</option><option value="mobile_money">Mobile Money</option><option value="card">Carte</option><option value="cheque">Chèque</option><option value="other">Autre</option></select></label>
   <label>Référence bancaire / reçu<input name="reference" required maxLength={160}/></label>
   <label>Note (facultative)<input name="note" maxLength={2000}/></label>
  </div>
  {state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}
  <button className="quiet-button" disabled={pending}>{pending?"Enregistrement…":"Enregistrer le remboursement reçu"}</button>
 </form>;
}
export function SupplierRefundReceipt({organizationId,claimId,currency,requestedAmountMinor,refunds,accounts,canManage,today}:{organizationId:string;claimId:string;currency:string;requestedAmountMinor:number|string|null;refunds:Refund[];accounts:Account[];canManage:boolean;today:string}){
 const total=refunds.reduce((sum,refund)=>sum+BigInt(String(refund.amount_minor)),0n);
 const requested=requestedAmountMinor===null?0n:BigInt(String(requestedAmountMinor));
 const remaining=requested-total;
 return <section className="supplier-refund-receipt">
  <header><div><strong>Remboursements reçus</strong><small>{formatMinorAmount(total,currency)} reçus sur {formatMinorAmount(requested,currency)}</small></div><span>{formatMinorAmount(remaining,currency)} restant</span></header>
  {refunds.length>0&&<ul>{refunds.map(refund=><li key={refund.id}><span><b>{refund.reference}</b><small>{refund.received_on} · {methods[refund.method]??refund.method}</small></span><strong>{formatMinorAmount(refund.amount_minor,currency)}</strong></li>)}</ul>}
  {canManage&&remaining>0n&&<RefundForm organizationId={organizationId} claimId={claimId} currency={currency} availableMinor={remaining.toString()} accounts={accounts} today={today}/>}
 </section>;
}
