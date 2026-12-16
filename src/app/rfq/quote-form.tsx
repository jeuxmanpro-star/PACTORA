"use client";
import {useActionState,useMemo,useState} from "react";
import {submitSupplierRfqPortalQuoteAction} from "../app/[organizationId]/rfq-portal-actions";
type Line={id:string;description:string;quantity:number|string;position:number};
export function SupplierRfqQuoteForm({token,lines,currency}:{token:string;lines:Line[];currency:string}){
 const [prices,setPrices]=useState(lines.map(line=>({rfq_line_id:line.id,unitPrice:"",taxRate:"0"})));
 const [state,action,pending]=useActionState(submitSupplierRfqPortalQuoteAction,{});
 const serialized=useMemo(()=>JSON.stringify(prices.map(p=>({rfq_line_id:p.rfq_line_id,unit_price_minor:Number(p.unitPrice),tax_rate:Number(p.taxRate)}))),[prices]);
 return <form action={action} className="supplier-rfq-form">
  <input type="hidden" name="token" value={token}/><input type="hidden" name="lines" value={serialized}/>
  <div className="supplier-rfq-form-meta"><label>Référence de votre devis<input name="reference" maxLength={100} placeholder="Votre référence interne"/></label><label>Délai de livraison (jours)<input name="deliveryDays" type="number" min="0" max="3650" placeholder="Ex. 10"/></label><label>Offre valable jusqu&apos;au<input name="validUntil" type="date"/></label></div>
  <h2>Chiffrage des articles</h2><p>Renseignez un prix unitaire en unité monétaire mineure ({currency}) et le taux de taxe pour chaque ligne.</p>
  {lines.map((line,index)=><div className="supplier-rfq-price-line" key={line.id}>
   <div><strong>{line.position}. {line.description}</strong><small>Quantité demandée : {Number(line.quantity).toLocaleString("fr-FR")}</small></div>
   <label>Prix unitaire ({currency}, unité mineure)<input type="number" min="0" step="1" required value={prices[index].unitPrice} onChange={e=>setPrices(old=>old.map((p,i)=>i===index?{...p,unitPrice:e.target.value}:p))}/></label>
   <label>Taxe (%)<input type="number" min="0" max="100" step="0.001" required value={prices[index].taxRate} onChange={e=>setPrices(old=>old.map((p,i)=>i===index?{...p,taxRate:e.target.value}:p))}/></label>
  </div>)}
  <label>Conditions et observations<textarea name="notes" rows={4} maxLength={3000} placeholder="Précisions sur les délais, garanties, modalités de livraison…"/></label>
  {state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}
  <button className="primary-button" disabled={pending||prices.some(p=>p.unitPrice==="")}>{pending?"Transmission…":"Transmettre mon devis"}</button>
  <small>Après transmission, l&apos;offre est enregistrée dans le comparateur de l&apos;organisation et ne peut plus être modifiée via ce lien.</small>
 </form>;
}
