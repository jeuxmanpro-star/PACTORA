"use client";
import {useMemo,useState} from "react";
import {useActionState} from "react";
import {linkPurchaseOrderExpenseAction} from "./procurement-actions";

type BillLine={id:string;description:string;quantity:number|string;unit_price_minor:number|string;tax_rate:number|string;line_total_minor:number|string};
type Bill={id:string;expense_number:string;description:string;total_minor:number|string;lines:BillLine[]};
type OrderLine={id:string;description:string;quantity:number|string;acceptedQuantity:number};
export function PurchaseOrderInvoiceReconciliation({organizationId,purchaseOrderId,expenses,orderLines}:{organizationId:string;purchaseOrderId:string;expenses:Bill[];orderLines:OrderLine[]}){
 const [selectedId,setSelectedId]=useState(expenses[0]?.id??"");
 const [mapping,setMapping]=useState<Record<string,string>>({});
 const [state,action,pending]=useActionState(linkPurchaseOrderExpenseAction,{});
 const selected=expenses.find(x=>x.id===selectedId);
 const matches=useMemo(()=>selected?.lines.map(line=>({expense_line_id:line.id,purchase_order_line_id:mapping[line.id]??"",quantity:Number(line.quantity)}))??[],[selected,mapping]);
 const ready=Boolean(selected&&selected.lines.length>0&&matches.every(x=>x.purchase_order_line_id&&Number.isFinite(x.quantity)&&x.quantity>0));
 if(!expenses.length)return null;
 return <form action={action} className="procurement-link-form procurement-three-way-match">
  <strong>Rapprochement à trois pièces</strong>
  <p>Associez chaque ligne de facture aux marchandises réceptionnées et acceptées. Le système contrôle ensuite les quantités, les prix et les taxes approuvés.</p>
  <input type="hidden" name="organizationId" value={organizationId}/>
  <input type="hidden" name="purchaseOrderId" value={purchaseOrderId}/>
  <input type="hidden" name="matches" value={JSON.stringify(matches)}/>
  <label>Facture fournisseur<select name="expenseId" value={selectedId} onChange={event=>{setSelectedId(event.target.value);setMapping({});}} required><option value="" disabled>Choisir une facture brouillon</option>{expenses.map(e=><option key={e.id} value={e.id}>{e.expense_number} · {e.description} · {e.total_minor}</option>)}</select></label>
  {selected&&<div className="procurement-three-way-lines">{selected.lines.map(line=><label key={line.id}><span><b>{line.description}</b><small>Qté facturée : {Number(line.quantity).toLocaleString("fr-FR")} · Total : {Number(line.line_total_minor).toLocaleString("fr-FR")}</small></span><select value={mapping[line.id]??""} onChange={event=>setMapping(old=>({...old,[line.id]:event.target.value}))} required><option value="" disabled>Associer à une ligne acceptée</option>{orderLines.filter(orderLine=>orderLine.acceptedQuantity>=Number(line.quantity)).map(orderLine=><option key={orderLine.id} value={orderLine.id}>{orderLine.description} · accepté : {orderLine.acceptedQuantity.toLocaleString("fr-FR")}</option>)}</select></label>)}</div>}
  {state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}
  <button className="quiet-button" disabled={pending||!ready}>{pending?"Vérification et rapprochement…":"Vérifier et rapprocher la facture"}</button>
 </form>;
}
