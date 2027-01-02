"use client";
import { useMemo,useState } from "react";
import { currencyFractionDigits, formatMinorAmount } from "@/lib/money";
import { filterPersonalEntries, summarizePersonalFinance, personalFinanceCsv, parsePersonalAmount, type PersonalFinanceEntry } from "@/lib/personal-finance-summary";
type Entry = PersonalFinanceEntry;
const methods=[{value:"cash",label:"Espèces"},{value:"mobile_money",label:"Mobile Money"},{value:"bank_transfer",label:"Virement"},{value:"card",label:"Carte"},{value:"other",label:"Autre"}];
const categoriesIncome=["Salaire","Vente","Prestation","Remboursement","Autre revenu"];
const categoriesExpense=["Alimentation","Transport","Logement","Santé","Éducation","Factures","Loisirs","Achats","Autre dépense"];
const digits = currencyFractionDigits;
const money = formatMinorAmount;
export function PersonalFinanceStudio({initialEntries}:{initialEntries:Entry[]}){
 const [entries,setEntries]=useState(initialEntries);const [currency,setCurrency]=useState("XOF");
 const [month,setMonth]=useState("");const [loadingCurrency,setLoadingCurrency]=useState(false);const [loadError,setLoadError]=useState("");
 const [type,setType]=useState<"income"|"expense">("expense");const [amount,setAmount]=useState("");const [category,setCategory]=useState("Alimentation");
 const [description,setDescription]=useState("");const [merchant,setMerchant]=useState("");const [method,setMethod]=useState("cash");
 const [date,setDate]=useState(new Date().toLocaleDateString("en-CA"));const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const [editingId,setEditingId]=useState<string|null>(null);const [savingEdit,setSavingEdit]=useState(false);const [editDraft,setEditDraft]=useState({entry_type:"expense" as "income"|"expense",amount:"",category:"",description:"",merchant:"",payment_method:"cash",occurred_on:new Date().toLocaleDateString("en-CA")});
 const currencyEntries=useMemo(()=>filterPersonalEntries(entries,currency,""),[entries,currency]);
 const visible=useMemo(()=>filterPersonalEntries(entries,currency,month),[entries,currency,month]);
 const summary=useMemo(()=>summarizePersonalFinance(visible),[visible]);
 const {income,expense,balance}=summary;
 const months=useMemo(()=>Array.from({length:6},(_,i)=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-(5-i));const key=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");return{key,label:d.toLocaleDateString("fr-FR",{month:"short"}),income:0n,expense:0n};}).map(m=>{for(const e of currencyEntries){if(e.occurred_on.slice(0,7)===m.key)m[e.entry_type]+=BigInt(e.amount_minor);}return m;}),[currencyEntries]);
 const max=months.reduce((largest,m)=>m.income>largest||m.expense>largest?(m.income>m.expense?m.income:m.expense):largest,1n);
 async function load(nextCurrency:string){
  setLoadingCurrency(true);setLoadError("");setError("");setNotice("");
  try{const r=await fetch("/api/personal-finance/entries?currency="+nextCurrency,{cache:"no-store"});const d=await r.json();
   if(!r.ok||!Array.isArray(d.entries))throw new Error(d.error||"Impossible de charger cette devise.");
   setEntries(old=>[...old.filter(e=>e.currency_code!==nextCurrency),...d.entries]);setCurrency(nextCurrency);setEditingId(null);
  }catch(e){setLoadError(e instanceof Error?e.message:"Impossible de charger cette devise. Réessayez.");}finally{setLoadingCurrency(false);}
 }
 async function submit(event:React.FormEvent<HTMLFormElement>){event.preventDefault();setBusy(true);setError("");setNotice("");
  const minor=parsePersonalAmount(amount,currency);
  if(minor===null){setError("Saisissez un montant positif, sans décimales pour le FCFA et avec au plus deux décimales pour EUR/USD.");setBusy(false);return;}
  try{const r=await fetch("/api/personal-finance/entries",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({entry_type:type,amount_minor:String(minor),currency_code:currency,category,description,merchant,payment_method:method,occurred_on:date})});const d=await r.json();if(!r.ok)throw new Error(d.error);setEntries(old=>[d.entry,...old]);setAmount("");setDescription("");setMerchant("");setNotice("Opération enregistrée.");}
  catch(e){setError(e instanceof Error?e.message:"Enregistrement impossible.");}finally{setBusy(false);}
 }
 function startEdit(entry:Entry){
  const precision=digits(entry.currency_code);
  setEditingId(entry.id);setError("");setNotice("");
  setEditDraft({entry_type:entry.entry_type,amount:(BigInt(entry.amount_minor)/10n**BigInt(precision)).toString()+(precision?"."+(BigInt(entry.amount_minor)%10n**BigInt(precision)).toString().padStart(precision,"0"):""),category:entry.category,description:entry.description,merchant:entry.merchant??"",payment_method:entry.payment_method,occurred_on:entry.occurred_on});
 }
 async function saveEdit(id:string,currencyCode:string){
  const minor=parsePersonalAmount(editDraft.amount,currencyCode);
  if(minor===null){setError("Saisissez un montant positif, sans décimales pour le FCFA et avec au plus deux décimales pour EUR/USD.");return;}
  if(!editDraft.category.trim()||editDraft.category.trim().length>80){setError("La catégorie doit contenir entre 1 et 80 caractères.");return;}
  setSavingEdit(true);setError("");setNotice("");
  try{
   const r=await fetch("/api/personal-finance/entries/"+id,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({entry_type:editDraft.entry_type,amount_minor:String(minor),currency_code:currencyCode,category:editDraft.category,description:editDraft.description,merchant:editDraft.merchant,payment_method:editDraft.payment_method,occurred_on:editDraft.occurred_on})});
   const d=await r.json();if(!r.ok)throw new Error(d.error||"Modification impossible.");
   setEntries(old=>old.map(entry=>entry.id===id?d.entry:entry));setEditingId(null);setNotice("Opération modifiée.");
  }catch(e){setError(e instanceof Error?e.message:"Modification impossible.");}
  finally{setSavingEdit(false);}
 }
 async function remove(id:string){if(!window.confirm("Supprimer définitivement cette opération ?"))return;try{const r=await fetch("/api/personal-finance/entries/"+id,{method:"DELETE"});const d=await r.json();if(!r.ok)throw new Error(d.error);setEntries(old=>old.filter(e=>e.id!==id));}catch(e){setError(e instanceof Error?e.message:"Suppression impossible.");}}
 function exportCsv(){
  const blob=new Blob([personalFinanceCsv(visible)],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download="pactora-finances-"+currency+"-"+(month||"toutes-periodes")+".csv";
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 return <div className="personal-finance">
  <section className="personal-finance-head"><div><p className="eyebrow">PACTORA · PILOTAGE PERSONNEL</p><h1>Mes finances.</h1><p>Suivez vos revenus, vos achats et vos dépenses au quotidien. Vos données personnelles restent séparées des organisations.</p></div><label className="pf-currency">Devise de lecture<select disabled={loadingCurrency||busy||savingEdit} value={currency} onChange={e=>void load(e.target.value)}><option value="XOF">FCFA · XOF</option><option value="EUR">Euro · EUR</option><option value="USD">Dollar · USD</option></select></label></section>
  <section className="pf-card pf-filters" aria-label="Période d’analyse"><label>Mois analysé<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label><button type="button" onClick={()=>setMonth("")} disabled={!month}>Toutes les périodes</button><p>{month?"Analyse du mois "+month:"Analyse de toutes les opérations chargées"} · {currency}</p></section>
  {loadingCurrency&&<p role="status">Chargement de la devise…</p>}{loadError&&<p className="pf-error" role="alert">{loadError} Les données précédentes sont conservées.</p>}
  {(entries.length>=1000||currencyEntries.length>=1000)&&<p className="pf-error" role="status">Le chargement est limité à 1 000 opérations. Les totaux et exports portent uniquement sur les opérations chargées, pas nécessairement tout votre historique.</p>}
  <section className="pf-kpis"><article><span>REVENUS ENREGISTRÉS</span><strong>{money(income,currency)}</strong><small>{summary.incomeCount} entrée(s)</small></article><article><span>DÉPENSES ENREGISTRÉES</span><strong>{money(expense,currency)}</strong><small>{summary.expenseCount} sortie(s)</small></article><article><span>DIFFÉRENCE</span><strong className={balance>=0n?"pf-positive":"pf-negative"}>{money(balance,currency)}</strong><small>Revenus moins dépenses consignés</small></article></section>
  <div className="pf-layout"><section className="pf-card"><div className="pf-card-head"><div><p className="eyebrow">NOUVELLE OPÉRATION</p><h2>Ajouter une entrée</h2></div></div>
   <div className="pf-type"><button type="button" className={type==="expense"?"active":""} onClick={()=>{setType("expense");setCategory("Alimentation");}}>− Dépense</button><button type="button" className={type==="income"?"active":""} onClick={()=>{setType("income");setCategory("Salaire");}}>＋ Revenu</button></div>
   <form className="pf-form" onSubmit={submit}><label>Montant ({currency})<input required inputMode="decimal" type="text" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={currency==="XOF"?"Ex. 2500":"Ex. 25,00"}/></label>
    <label>Catégorie<input required maxLength={80} list="pf-categories" value={category} onChange={e=>setCategory(e.target.value)} placeholder="Ex. Transport"/><datalist id="pf-categories">{(type==="income"?categoriesIncome:categoriesExpense).map(c=><option key={c} value={c}/>)}</datalist></label>
    <label>Date<input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <label>Mode de paiement<select value={method} onChange={e=>setMethod(e.target.value)}>{methods.map(m=><option key={m.value} value={m.value}>{m.label}</option>)}</select></label>
    <label>Commerçant / source (facultatif)<input maxLength={160} value={merchant} onChange={e=>setMerchant(e.target.value)} placeholder="Ex. Boutique, employeur…"/></label>
    <label className="pf-wide">Note (facultatif)<textarea rows={2} maxLength={500} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Détail de l'opération…"/></label>
    {error&&<p className="pf-error pf-wide" role="alert">{error}</p>}{notice&&<p className="pf-notice pf-wide" role="status">{notice}</p>}
    <button className="pf-submit pf-wide" disabled={busy||loadingCurrency}>{busy?"Enregistrement…":"Enregistrer l’opération ↗"}</button>
   </form>
  </section>
  <section className="pf-card"><div className="pf-card-head"><div><p className="eyebrow">TENDANCE SUR SIX MOIS</p><h2>Entrées et sorties</h2></div></div><div className="pf-legend"><span><i className="income"/>Revenus</span><span><i className="expense"/>Dépenses</span></div><div className="pf-chart">{months.map(m=><div className="pf-month" key={m.key}><div className="pf-bars"><i className="income" style={{height:Math.max(2,Number(m.income*10000n/max)/100)+"%"}} title={money(m.income,currency)}/><i className="expense" style={{height:Math.max(2,Number(m.expense*10000n/max)/100)+"%"}} title={money(m.expense,currency)}/></div><small>{m.label}</small></div>)}</div><div className="pf-chart-note">Les montants sont comparés uniquement dans la devise sélectionnée. Ce journal ne constitue pas un relevé bancaire.</div></section></div>
  <section className="pf-card" aria-label="Dépenses par catégorie"><div className="pf-card-head"><div><p className="eyebrow">RÉPARTITION DES ACHATS</p><h2>Dépenses par catégorie</h2><small>Même période et devise que les totaux et le journal</small></div></div>
   {summary.categories.length?<ul className="pf-category-list">{summary.categories.map(group=><li key={group.category}><div><strong>{group.category}</strong><span>{money(group.amount,currency)} · {group.percentage.toLocaleString("fr-FR")}%</span></div><progress value={group.percentage} max={100} aria-label={"Part des dépenses : "+group.category}/><small>{group.count} opération(s)</small></li>)}</ul>:<p>Aucune dépense pour cette période dans cette devise.</p>}
  </section>
  <section className="pf-card pf-history"><div className="pf-card-head"><div><p className="eyebrow">JOURNAL PERSONNEL</p><h2>Mes dernières opérations</h2><small>{visible.length} opération(s) en {currency}</small></div><button type="button" className="pf-export" onClick={exportCsv} disabled={loadingCurrency||!visible.length}>Exporter CSV ↓</button></div>
   {visible.length?<div className="pf-entry-list">{visible.slice(0,250).map(e=>editingId===e.id?<article className="pf-entry pf-entry-edit" key={e.id}><form className="pf-edit-form" onSubmit={event=>{event.preventDefault();void saveEdit(e.id,e.currency_code);}}>
    <label>Type<select value={editDraft.entry_type} onChange={event=>setEditDraft(d=>({...d,entry_type:event.target.value as "income"|"expense"}))}><option value="expense">Dépense</option><option value="income">Revenu</option></select></label>
    <label>Montant ({e.currency_code})<input required type="text" inputMode="decimal" value={editDraft.amount} onChange={event=>setEditDraft(d=>({...d,amount:event.target.value}))}/></label>
    <label>Catégorie<input required maxLength={80} value={editDraft.category} onChange={event=>setEditDraft(d=>({...d,category:event.target.value}))}/></label>
    <label>Date<input required type="date" value={editDraft.occurred_on} onChange={event=>setEditDraft(d=>({...d,occurred_on:event.target.value}))}/></label>
    <label>Mode de paiement<select value={editDraft.payment_method} onChange={event=>setEditDraft(d=>({...d,payment_method:event.target.value}))}>{methods.map(m=><option key={m.value} value={m.value}>{m.label}</option>)}</select></label>
    <label>Commerçant<input maxLength={160} value={editDraft.merchant} onChange={event=>setEditDraft(d=>({...d,merchant:event.target.value}))}/></label>
    <label>Note<textarea rows={2} maxLength={500} value={editDraft.description} onChange={event=>setEditDraft(d=>({...d,description:event.target.value}))}/></label>
    <div className="pf-edit-actions"><button type="submit" disabled={savingEdit}>{savingEdit?"Enregistrement…":"Enregistrer"}</button><button type="button" onClick={()=>setEditingId(null)} disabled={savingEdit}>Annuler</button></div>
   </form></article>:<article className="pf-entry" key={e.id}><span className={"pf-entry-icon "+e.entry_type}>{e.entry_type==="income"?"＋":"−"}</span><div className="pf-entry-main"><strong>{e.category}</strong><small>{e.merchant||e.description||methods.find(m=>m.value===e.payment_method)?.label} · {e.occurred_on}</small></div><b className={e.entry_type==="income"?"pf-positive":"pf-negative"}>{e.entry_type==="income"?"+":"−"}{money(e.amount_minor,currency)}</b><button type="button" className="pf-edit" aria-label="Modifier l’opération" title="Modifier" onClick={()=>startEdit(e)}>✎</button><button type="button" className="pf-delete" aria-label="Supprimer l’opération" onClick={()=>void remove(e.id)}>×</button></article>)}</div>:<div className="workspace-empty"><h3>Aucune opération enregistrée.</h3><p>Ajoutez vos premiers revenus et dépenses pour commencer à suivre votre budget personnel.</p></div>}
   {visible.length>250&&<p className="pf-chart-note">Les 250 opérations les plus récentes sont affichées. L’export CSV inclut toutes les opérations chargées.</p>}
  </section>
  <p className="pf-privacy">Journal privé : seul votre compte peut consulter, modifier ou supprimer ces opérations. Les données personnelles ne sont pas partagées avec vos organisations.</p>
 </div>;
}
