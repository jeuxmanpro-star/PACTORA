"use client";

import { useActionState, useState } from "react";
import { currencyFractionDigits } from "@/lib/money";
import {
  addReconciliationLineAction, closeReconciliationAction, importReconciliationCsvAction, matchReconciliationLineAction,
  openReconciliationAction, type ReconciliationActionState,
} from "./cash-reconciliation-actions";

type Account = { id: string; name: string; currency: string; status: string };
type Movement = { movement_id: string; source_type: string; movement_date: string; direction: "in"|"out"; amount_minor: number|string; currency: string; description: string; account_id: string };
function minor(value: string, currency: string): string {
  const digits = currencyFractionDigits(currency);
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return "";
  const [whole, fraction=""] = normalized.split(".");
  if (fraction.length > digits) return "";
  const amount = BigInt(whole) * (10n ** BigInt(digits)) + BigInt((fraction + "0".repeat(digits)).slice(0,digits) || "0");
  return amount > BigInt(Number.MAX_SAFE_INTEGER) ? "" : amount.toString();
}
function signedMinor(value: string, currency: string): string {
  const digits = currencyFractionDigits(currency);
  const normalized = value.trim().replace(",", ".");
  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  if (!/^\d+(?:\.\d+)?$/.test(unsigned)) return "";
  const [whole, fraction=""] = unsigned.split(".");
  if (fraction.length > digits) return "";
  const amount = BigInt(whole) * (10n ** BigInt(digits)) + BigInt((fraction + "0".repeat(digits)).slice(0,digits) || "0");
  const signed = negative ? -amount : amount;
  return signed < -BigInt(Number.MAX_SAFE_INTEGER) || signed > BigInt(Number.MAX_SAFE_INTEGER) ? "" : signed.toString();
}
function Feedback({state}:{state:ReconciliationActionState}) {
  return <>{state.error && <p className="auth-error" role="alert">{state.error}</p>}{state.success && <p className="auth-success" role="status">{state.success}</p>}</>;
}

export function OpenReconciliationForm({organizationId,accounts,today}:{organizationId:string;accounts:Account[];today:string}) {
  const active=accounts.filter(a=>a.status==="active");
  const [accountId,setAccountId]=useState(active[0]?.id??"");
  const account=active.find(a=>a.id===accountId);
  const [opening,setOpening]=useState("0"),[closing,setClosing]=useState("0");
  const [state,action,pending]=useActionState(openReconciliationAction,{});
  return <form action={action} className="cash-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="currency" value={account?.currency??""}/>
    <input type="hidden" name="openingBalanceMinor" value={account?signedMinor(opening,account.currency):""}/>
    <input type="hidden" name="closingBalanceMinor" value={account?signedMinor(closing,account.currency):""}/>
    <div className="cash-form-grid">
      <label>Compte bancaire / caisse<select name="accountId" value={accountId} onChange={e=>{setAccountId(e.target.value);setOpening("0");setClosing("0");}} required>{active.map(a=><option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></label>
      <label>Début de période<input type="date" name="periodStart" max={today} required/></label>
      <label>Fin de période<input type="date" name="periodEnd" defaultValue={today} max={today} required/></label>
      <label>Solde initial du relevé ({account?.currency??"—"})<input type="number" step="any" value={opening} onChange={e=>setOpening(e.target.value)} required/></label>
      <label>Solde final du relevé ({account?.currency??"—"})<input type="number" step="any" value={closing} onChange={e=>setClosing(e.target.value)} required/></label>
    </div>
    {!active.length && <p className="auth-error">Aucun compte actif. Créez d’abord un compte de trésorerie.</p>}
    <p className="cash-form-note">Les soldes sont saisis dans la devise du compte. Le rapprochement n’ajoute aucune écriture au journal.</p>
    <Feedback state={state}/>
    <button className="cash-submit" type="submit" disabled={pending||!account||!signedMinor(opening,account.currency)||!signedMinor(closing,account.currency)}>{pending?"Ouverture…":"Ouvrir le rapprochement"}</button>
  </form>;
}

export function AddStatementLineForm({organizationId,reconciliationId,currency,today}:{organizationId:string;reconciliationId:string;currency:string;today:string}) {
  const [amount,setAmount]=useState("");
  const [state,action,pending]=useActionState(addReconciliationLineAction,{});
  return <form action={action} className="cash-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="reconciliationId" value={reconciliationId}/>
    <input type="hidden" name="currency" value={currency}/>
    <input type="hidden" name="amountMinor" value={minor(amount,currency)}/>
    <div className="cash-form-grid">
      <label>Date de valeur<input type="date" name="transactionDate" max={today} required/></label>
      <label>Libellé du relevé<input name="description" maxLength={500} required placeholder="Virement reçu, frais bancaires…"/></label>
      <label>Référence externe<input name="externalReference" maxLength={160}/></label>
      <label>Sens<select name="direction" defaultValue="out"><option value="in">Entrée</option><option value="out">Sortie</option></select></label>
      <label>Montant ({currency})<input type="number" min="0" step="any" value={amount} onChange={e=>setAmount(e.target.value)} required/></label>
    </div>
    <Feedback state={state}/>
    <button className="quiet-button" type="submit" disabled={pending||!minor(amount,currency)||minor(amount,currency)==="0"}>{pending?"Ajout…":"Ajouter la ligne du relevé"}</button>
  </form>;
}


import { parseBankStatementCsv, type ImportedStatementRow } from "@/lib/bank-statement-csv";

export function ImportStatementCsvForm({organizationId,reconciliationId,currency}:{organizationId:string;reconciliationId:string;currency:string}) {
  const [state,action,pending]=useActionState(importReconciliationCsvAction,{});
  const [rows,setRows]=useState<ImportedStatementRow[]>([]);
  const [errors,setErrors]=useState<string[]>([]);
  const [filename,setFilename]=useState("");
  const [delimiter,setDelimiter]=useState("");
  async function readFile(file?:File) {
    setRows([]); setErrors([]); setFilename(file?.name??""); setDelimiter("");
    if(!file) return;
    if(file.size>2_000_000){setErrors(["Fichier trop volumineux (maximum 2 Mo)."]);return;}
    const parsed=parseCsvRows(await file.text(),currency);
    setRows(parsed.rows); setErrors(parsed.errors); setDelimiter(parsed.delimiter==="\t"?"tabulation":parsed.delimiter);
  }
  const ready=rows.length>0&&errors.length===0;
  return <form action={action} className="cash-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="reconciliationId" value={reconciliationId}/>
    <input type="hidden" name="rowsJson" value={JSON.stringify(rows)}/>
    <label>Importer un relevé CSV<input type="file" accept=".csv,text/csv" onChange={event=>void readFile(event.target.files?.[0])}/></label>
    <p className="cash-form-note">Formats détectés automatiquement : virgule, point-virgule ou tabulation. En-têtes requis : date, libellé, montant, sens. Date acceptée : AAAA-MM-JJ ou JJ/MM/AAAA. Maximum 2 Mo et 2 000 lignes.</p>
    {filename&&<p className="cash-form-note">{filename}{delimiter?` · séparateur : ${delimiter}`:""}</p>}
    {rows.length>0&&<div className="cash-total-strip"><article><small>LIGNES PRÊTES</small><strong>{rows.length}</strong></article><article><small>DEVISE</small><strong>{currency}</strong></article><article><small>ERREURS</small><strong>{errors.length}</strong></article></div>}
    {errors.length>0&&<div className="auth-error" role="alert"><strong>Import bloqué — corrigez le fichier :</strong><ul>{errors.slice(0,8).map((error,index)=><li key={index}>{error}</li>)}</ul>{errors.length>8&&<p>{errors.length-8} autre(s) erreur(s).</p>}</div>}
    {rows.length>0&&<div className="cash-reconciliation-lines"><h4>Aperçu des premières lignes</h4>{rows.slice(0,6).map((item,index)=><p key={item.source_line_key}>{item.transaction_date} · {item.description} · {item.direction==="in"?"Entrée":"Sortie"} · {item.amount_minor} unités mineures {currency}</p>)}</div>}
    <Feedback state={state}/>
    <button className="quiet-button" type="submit" disabled={pending||!ready}>{pending?"Import atomique…":`Importer ${rows.length} ligne(s)`}</button>
  </form>;
}

export function MatchStatementLineForm({organizationId,lineId,movements}:{organizationId:string;lineId:string;movements:Movement[]}) {
  const [state,action,pending]=useActionState(matchReconciliationLineAction,{});
  return <form action={action} className="cash-reconcile-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="lineId" value={lineId}/>
    <label>Mouvement Pactora correspondant<select name="movementKey" defaultValue="" required>
      <option value="" disabled>Choisir un mouvement existant</option>
      {movements.map(m=><option key={m.source_type+":"+m.movement_id} value={m.source_type+"|"+m.movement_id}>{m.movement_date} · {m.direction==="in"?"Entrée":"Sortie"} · {m.description} · {m.amount_minor} {m.currency} · {m.source_type}</option>)}
    </select></label>
    <Feedback state={state}/>
    <button className="quiet-button" type="submit" disabled={pending||!movements.length}>{pending?"Rapprochement…":"Rapprocher"}</button>
  </form>;
}

export function CloseReconciliationForm({organizationId,reconciliationId}:{organizationId:string;reconciliationId:string}) {
  const [state,action,pending]=useActionState(closeReconciliationAction,{});
  return <form action={action}>
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="reconciliationId" value={reconciliationId}/>
    <Feedback state={state}/>
    <button className="cash-submit" type="submit" disabled={pending}>{pending?"Vérification…":"Vérifier et clôturer"}</button>
  </form>;
}
