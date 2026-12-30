"use client";
import {useActionState,useState} from "react";
import {currencyFractionDigits,formatMinorAmount} from "@/lib/money";
import {allocateReconciliationMovementAction,removeReconciliationAllocationAction,recordBankFeeFromReconciliationLineAction,type ReconciliationAllocationActionState} from "./cash-reconciliation-allocation-actions";
type Suggestion={movement_id:string;source_type:string;movement_date:string;direction:"in"|"out";amount_minor:number|string;remaining_amount_minor:number|string;currency:string;description:string;confidence_score:number;matchable:boolean;reasons:string[]};
type Allocation={id:string;source_type:string;movement_id:string;amount_minor:number|string};
function decimalFromMinor(v:string,c:string){const d=currencyFractionDigits(c),n=BigInt(v),f=10n**BigInt(d),w=n/f,x=(n%f).toString().padStart(d,"0");return d?`${w}.${x}`:w.toString();}
function minorFromDecimal(v:string,c:string){const d=currencyFractionDigits(c),s=v.trim().replace(",",".");if(!/^\d+(?:\.\d+)?$/.test(s))return "";const [w,x=""]=s.split(".");if(x.length>d)return "";const n=BigInt(w)*(10n**BigInt(d))+BigInt((x+"0".repeat(d)).slice(0,d)||"0");return n>0n?n.toString():"";}
function Feedback({state}:{state:ReconciliationAllocationActionState}){return <>{state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}</>;}
function RemoveAllocation({organizationId,id}:{organizationId:string;id:string}){
 const [state,action,pending]=useActionState(removeReconciliationAllocationAction,{});
 return <form action={action} className="cash-allocation-remove"><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="allocationId" value={id}/><Feedback state={state}/><button className="quiet-button" type="submit" disabled={pending}>{pending?"Retrait…":"Retirer"}</button></form>;
}
export function AllocateStatementLineForm({organizationId,lineId,transactionDate,direction,currency,remainingMinor,allocations,suggestions}:{organizationId:string;lineId:string;transactionDate:string;direction:"in"|"out";currency:string;remainingMinor:string;allocations:Allocation[];suggestions:Suggestion[]}){
 const eligible=suggestions.filter(x=>x.movement_date===transactionDate&&x.direction===direction&&x.currency===currency&&BigInt(String(x.remaining_amount_minor))>0n);
 const [key,setKey]=useState(eligible[0]?eligible[0].source_type+"|"+eligible[0].movement_id:"");const activeKey=eligible.some(x=>x.source_type+"|"+x.movement_id===key)?key:(eligible[0]?eligible[0].source_type+"|"+eligible[0].movement_id:"");const selected=eligible.find(x=>x.source_type+"|"+x.movement_id===activeKey);
 const cap=selected?(BigInt(String(selected.remaining_amount_minor))<BigInt(remainingMinor)?BigInt(String(selected.remaining_amount_minor)):BigInt(remainingMinor)):0n;
 const [amount,setAmount]=useState(cap>0n?decimalFromMinor(cap.toString(),currency):"");const [state,action,pending]=useActionState(allocateReconciliationMovementAction,{});
 const amountMinor=minorFromDecimal(amount,currency),valid=!!selected&&amountMinor!==""&&BigInt(amountMinor)<=BigInt(remainingMinor)&&BigInt(amountMinor)<=BigInt(String(selected.remaining_amount_minor));
 return <div className="cash-reconciliation-allocation">
 {allocations.length>0&&<div className="cash-allocation-list"><strong>Affectations enregistrées</strong>{allocations.map(a=><div className="cash-allocation-row" key={a.id}><span>{a.source_type.replaceAll("_"," ")} · {a.movement_id.slice(0,8)}</span><strong>{formatMinorAmount(BigInt(String(a.amount_minor)),currency)}</strong><RemoveAllocation organizationId={organizationId} id={a.id}/></div>)}</div>}
 {eligible.length>0?<form action={action} className="cash-allocation-form">
 <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="lineId" value={lineId}/><input type="hidden" name="movementKey" value={activeKey}/><input type="hidden" name="amountMinor" value={amountMinor}/>
 <label>Écriture à affecter<select value={activeKey} onChange={e=>{const k=e.target.value;setKey(k);const c=eligible.find(x=>x.source_type+"|"+x.movement_id===k);if(c){const v=BigInt(String(c.remaining_amount_minor))<BigInt(remainingMinor)?BigInt(String(c.remaining_amount_minor)):BigInt(remainingMinor);setAmount(decimalFromMinor(v.toString(),currency));}}}>{eligible.map(x=><option key={x.source_type+"|"+x.movement_id} value={x.source_type+"|"+x.movement_id}>{x.movement_date} · {x.description} · reste {formatMinorAmount(BigInt(String(x.remaining_amount_minor)),currency)}</option>)}</select></label>
 <label>Montant à affecter ({currency})<input type="number" min="0" step={currencyFractionDigits(currency)?"0."+"0".repeat(currencyFractionDigits(currency)-1)+"1":"1"} value={amount} onChange={e=>setAmount(e.target.value)} required/></label>
 {selected&&<p className="cash-form-note">Confiance : {selected.confidence_score}/100 · {selected.reasons.join(" · ")}</p>}<p className="cash-form-note">Reste sur la ligne : {formatMinorAmount(BigInt(remainingMinor),currency)}. Une écriture peut couvrir plusieurs lignes ; une ligne peut recevoir plusieurs écritures.</p><Feedback state={state}/><button className="quiet-button" type="submit" disabled={pending||!valid}>{pending?"Affectation…":"Affecter ce montant"}</button>
 </form>:<p className="cash-form-note">Aucune écriture disponible à la même date, avec le même sens et la même devise. Les candidats décalés restent informatifs.</p>}
 </div>;
}

export function RecordBankFeeForm({organizationId,lineId,statementDescription}:{organizationId:string;lineId:string;statementDescription:string}){
 const [state,action,pending]=useActionState(recordBankFeeFromReconciliationLineAction,{});
 const [description,setDescription]=useState(/^frais|commission|agios/i.test(statementDescription.trim())?statementDescription.trim().slice(0,240):"Frais bancaires — "+statementDescription.trim().slice(0,220));
 return <form action={action} className="cash-bank-fee-form">
  <input type="hidden" name="organizationId" value={organizationId}/>
  <input type="hidden" name="lineId" value={lineId}/>
  <label>Libellé de la dépense<input name="description" value={description} onChange={e=>setDescription(e.target.value)} minLength={3} maxLength={240} required/></label>
  <label>Note comptable (facultative)<input name="notes" maxLength={2000} placeholder="Ex. commission de tenue de compte"/></label>
  <p className="cash-form-note">Pactora créera une dépense « Frais bancaires », l’approuvera, enregistrera le décaissement depuis le compte de ce relevé et affectera exactement le reliquat. TVA non déduite automatiquement : vérifiez le justificatif bancaire avant validation.</p>
  <Feedback state={state}/>
  <button className="quiet-button" type="submit" disabled={pending||description.trim().length<3}>{pending?"Comptabilisation…":"Comptabiliser les frais bancaires"}</button>
 </form>;
}
