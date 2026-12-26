"use client";

import { useActionState, useState } from "react";
import { currencyFractionDigits } from "@/lib/money";
import { parseBankStatementFile } from "@/lib/bank-statement-formats";
import type { ImportedStatementRow } from "@/lib/bank-statement-csv";
import {
  addReconciliationLineAction, attachReconciliationDocumentAction, closeReconciliationAction, importReconciliationCsvAction, matchReconciliationLineAction,
  openReconciliationDiscrepancyAction, resolveReconciliationDiscrepancyAction,
  openReconciliationAction, type ReconciliationActionState,
} from "./cash-reconciliation-actions";

type Account = { id: string; name: string; currency: string; status: string };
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


export function ImportStatementCsvForm({organizationId,reconciliationId,currency}:{organizationId:string;reconciliationId:string;currency:string}) {
  const [state,action,pending]=useActionState(importReconciliationCsvAction,{});
  const [rows,setRows]=useState<ImportedStatementRow[]>([]);
  const [errors,setErrors]=useState<string[]>([]);
  const [filename,setFilename]=useState("");
  const [delimiter,setDelimiter]=useState("");
  const [parsedProfile,setParsedProfile]=useState("");
  const [pdfBusy,setPdfBusy]=useState(false);
  const [pdfProgress,setPdfProgress]=useState("");

  async function readPdf(file:File) {
    setPdfBusy(true);
    setPdfProgress("Lecture du PDF dans le navigateur…");
    let destroyPdf:(()=>Promise<void>)|null=null;
    let terminateOcr:(()=>Promise<unknown>)|null=null;
    let recognize:( (canvas:HTMLCanvasElement)=>Promise<string>)|null=null;
    try {
      if(file.size>30*1024*1024) throw new Error("Le PDF dépasse la limite de 30 Mo.");
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-") throw new Error("Le fichier sélectionné n’est pas un PDF valide.");
      const {extractPdfText,shouldUsePdfText}=await import("@/lib/pdf-text-extraction");
      const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs",import.meta.url).toString();
      const pdf=await pdfjs.getDocument({data:bytes}).promise;
      destroyPdf=()=>pdf.destroy();
      if(pdf.numPages<1) throw new Error("Le PDF ne contient aucune page.");
      if(pdf.numPages>20) throw new Error("Le PDF contient "+pdf.numPages+" pages. La limite est de 20 pages.");
      const pageTexts:string[]=[];
      let nativePages=0,ocrPages=0;
      for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++) {
        setPdfProgress("Analyse de la page "+pageNumber+" sur "+pdf.numPages+"…");
        const page=await pdf.getPage(pageNumber);
        try {
          const content=await page.getTextContent();
          let text=extractPdfText(content.items as Array<{str?:string;transform?:number[];width?:number;height?:number;hasEOL?:boolean}>);
          if(shouldUsePdfText(text)) nativePages++;
          else {
            if(!recognize) {
              setPdfProgress("Chargement du moteur OCR français/anglais…");
              const {createWorker}=await import("tesseract.js");
              const worker=await createWorker("fra+eng",1,{logger:(event:{status?:string;progress?:number})=>{
                if(event.status) setPdfProgress("OCR : "+event.status+(typeof event.progress==="number"?" "+Math.round(event.progress*100)+" %":""));
              }});
              recognize=async canvas=>(await worker.recognize(canvas)).data.text.trim();
              terminateOcr=()=>worker.terminate();
            }
            setPdfProgress("Reconnaissance OCR de la page "+pageNumber+"…");
            const initial=page.getViewport({scale:1});
            const scale=Math.min(2,2400/Math.max(initial.width,initial.height));
            const viewport=page.getViewport({scale});
            const canvas=window.document.createElement("canvas");
            canvas.width=Math.max(1,Math.floor(viewport.width));
            canvas.height=Math.max(1,Math.floor(viewport.height));
            const context=canvas.getContext("2d",{willReadFrequently:true});
            if(!context) throw new Error("Impossible de préparer l’image de la page PDF.");
            await page.render({canvasContext:context,viewport}).promise;
            text=await recognize(canvas);
            canvas.width=0;canvas.height=0;
            ocrPages++;
          }
          pageTexts.push(text);
        } finally { page.cleanup(); }
      }
      const {parseBankStatementPdfText}=await import("@/lib/bank-statement-pdf");
      const parsed=parseBankStatementPdfText(pageTexts.join("\n"),currency);
      setRows(parsed.rows);setErrors(parsed.errors);setDelimiter("");setParsedProfile(parsed.detectedProfile);
      setPdfProgress("PDF analysé : "+nativePages+" page(s) avec texte natif, "+ocrPages+" page(s) OCR. Vérifiez chaque ligne avant import.");
    } catch(cause) {
      setRows([]);
      setErrors([cause instanceof Error?cause.message:"Impossible de lire ce relevé PDF."]);
      setPdfProgress("");
    } finally {
      if(terminateOcr) await terminateOcr().catch(()=>undefined);
      if(destroyPdf) await destroyPdf().catch(()=>undefined);
      setPdfBusy(false);
    }
  }

  async function readFile(file?:File) {
    setRows([]);setErrors([]);setFilename(file?.name??"");setDelimiter("");setParsedProfile("");setPdfProgress("");
    if(!file) return;
    if(file.type==="application/pdf"||file.name.toLowerCase().endsWith(".pdf")) { await readPdf(file);return; }
    if(file.size>2_000_000){setErrors(["Fichier trop volumineux (maximum 2 Mo)."]);return;}
    const parsed=parseBankStatementFile(await file.text(),file.name,currency);
    setRows(parsed.rows);setErrors(parsed.errors);setDelimiter(parsed.delimiter==="\t"?"tabulation":parsed.delimiter);setParsedProfile(parsed.detectedProfile);
  }
  const ready=rows.length>0&&errors.length===0;
  return <form action={action} className="cash-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="reconciliationId" value={reconciliationId}/>
    <input type="hidden" name="rowsJson" value={JSON.stringify(rows)}/>
    <label>Importer un relevé bancaire<input type="file" accept=".csv,.ofx,.qfx,.sta,.mt940,.940,.xml,.pdf,text/csv,application/xml,text/xml,application/pdf" onChange={event=>void readFile(event.target.files?.[0])}/></label>
    <p className="cash-form-note">Formats reconnus : CSV (Wave / FCFA, MTN MoMo et Mobile Money), OFX / QFX, SWIFT MT940, ISO 20022 CAMT.053 et PDF. Les PDF numériques sont extraits directement ; les pages scannées passent par OCR français/anglais. L’analyse PDF reste dans votre navigateur (30 Mo et 20 pages maximum). Les lignes ambiguës sont refusées plutôt que devinées. Vérifiez l’aperçu avant l’import ; aucun mouvement de trésorerie n’est créé.</p>
    {filename&&<p className="cash-form-note">{filename}{delimiter?" · séparateur : "+delimiter:""}{parsedProfile?" · profil : "+parsedProfile:""}</p>}
    {pdfProgress&&<p className="cash-form-note" role="status" aria-live="polite">{pdfProgress}</p>}
    {rows.length>0&&<div className="cash-total-strip"><article><small>LIGNES PRÊTES</small><strong>{rows.length}</strong></article><article><small>DEVISE</small><strong>{currency}</strong></article><article><small>ERREURS</small><strong>{errors.length}</strong></article></div>}
    {errors.length>0&&<div className="auth-error" role="alert"><strong>Import bloqué — corrigez le fichier :</strong><ul>{errors.slice(0,8).map((error,index)=><li key={index}>{error}</li>)}</ul>{errors.length>8&&<p>{errors.length-8} autre(s) erreur(s).</p>}</div>}
    {rows.length>0&&<div className="cash-reconciliation-lines"><h4>Aperçu des premières lignes</h4>{rows.slice(0,8).map((item,index)=><p key={item.source_line_key}>{item.transaction_date} · {item.description} · {item.direction==="in"?"Entrée":"Sortie"} · {item.amount_minor} unités mineures {currency}</p>)}</div>}
    <Feedback state={state}/>
    <button className="quiet-button" type="submit" disabled={pending||pdfBusy||!ready}>{pending?"Import atomique…":pdfBusy?"Analyse PDF…":"Importer "+rows.length+" ligne(s)"}</button>
  </form>;
}

type ReconciliationSuggestion = {
  movement_id:string;source_type:string;movement_date:string;direction:"in"|"out";
  amount_minor:number|string;currency:string;description:string;confidence_score:number;
  matchable:boolean;reasons:string[];
};
export function MatchStatementLineForm({organizationId,lineId,suggestions}:{organizationId:string;lineId:string;suggestions:ReconciliationSuggestion[]}) {
  const [state,action,pending]=useActionState(matchReconciliationLineAction,{});
  const exact=suggestions.filter(candidate=>candidate.matchable);
  return <div className="cash-reconciliation-match">
    <div className="cash-reconciliation-suggestions">
      <h5>Suggestions de correspondance</h5>
      {!suggestions.length?<p className="cash-form-note">Aucun mouvement candidat trouvé à proximité de cette date et de ce montant.</p>:suggestions.map(candidate=><article className="cash-reconciliation-suggestion" key={candidate.source_type+":"+candidate.movement_id}>
        <div className="cash-unattributed-heading">
          <strong>{candidate.description}</strong>
          <span className={candidate.matchable?"cash-state cash-state-active":"cash-state"}>{candidate.confidence_score}% · {candidate.matchable?"Exact":"À vérifier"}</span>
        </div>
        <p>{candidate.movement_date} · {candidate.direction==="in"?"Entrée":"Sortie"} · {candidate.amount_minor} {candidate.currency}</p>
        <small>{candidate.reasons.join(" · ")}</small>
        {!candidate.matchable&&<p className="cash-form-note">Cette proposition ne peut pas être validée : le rapprochement exige une date, un montant, un sens et une devise strictement identiques.</p>}
      </article>)}
    </div>
    {exact.length>0?<form action={action} className="cash-reconcile-form">
      <input type="hidden" name="organizationId" value={organizationId}/>
      <input type="hidden" name="lineId" value={lineId}/>
      <label>Confirmer manuellement un mouvement exact<select name="movementKey" defaultValue="" required>
        <option value="" disabled>Choisir une correspondance exacte</option>
        {exact.map(candidate=><option key={candidate.source_type+":"+candidate.movement_id} value={candidate.source_type+"|"+candidate.movement_id}>{candidate.movement_date} · {candidate.direction==="in"?"Entrée":"Sortie"} · {candidate.description} · {candidate.amount_minor} {candidate.currency}</option>)}
      </select></label>
      <Feedback state={state}/>
      <button className="quiet-button" type="submit" disabled={pending}>{pending?"Rapprochement…":"Confirmer le rapprochement"}</button>
    </form>:<p className="cash-form-note">Aucune suggestion ne satisfait les critères stricts. Aucun rapprochement automatique n’a été effectué.</p>}
  </div>;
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


type ReconciliationDocumentOption = { id:string; original_filename:string; title:string };
export function AttachReconciliationDocumentForm({organizationId,reconciliationId,lineId,documents}:{organizationId:string;reconciliationId:string;lineId?:string;documents:ReconciliationDocumentOption[]}) {
  const [state,action,pending]=useActionState(attachReconciliationDocumentAction,{});
  const [documentVersionId,setDocumentVersionId]=useState(documents[0]?.id??"");
  const [label,setLabel]=useState("Justificatif bancaire");
  return <form action={action} className="cash-form cash-reconciliation-evidence-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="reconciliationId" value={reconciliationId}/>
    {lineId&&<input type="hidden" name="lineId" value={lineId}/>}
    <label>Document privé du coffre<select name="documentVersionId" value={documentVersionId} onChange={event=>setDocumentVersionId(event.target.value)} required>
      <option value="" disabled>Choisir un document existant</option>
      {documents.map(document=><option key={document.id} value={document.id}>{document.title} · {document.original_filename}</option>)}
    </select></label>
    <label>Rôle du justificatif<input name="label" value={label} onChange={event=>setLabel(event.target.value)} minLength={2} maxLength={180} required/></label>
    {!documents.length&&<p className="cash-form-note">Aucun document actif n’est disponible dans le coffre de cette organisation. Importez d’abord le relevé ou son justificatif dans le coffre documentaire.</p>}
    <Feedback state={state}/>
    <button className="quiet-button" type="submit" disabled={pending||!documentVersionId||label.trim().length<2}>{pending?"Association…":"Associer le justificatif privé"}</button>
  </form>;
}

export function OpenReconciliationDiscrepancyForm({organizationId,reconciliationId,lineId}:{organizationId:string;reconciliationId:string;lineId?:string}) {
  const [state,action,pending]=useActionState(openReconciliationDiscrepancyAction,{});
  return <form action={action} className="cash-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="reconciliationId" value={reconciliationId}/>
    {lineId&&<input type="hidden" name="lineId" value={lineId}/>}
    <div className="cash-form-grid">
      <label>Nature de l’écart<select name="category" defaultValue="unknown_movement">
        <option value="amount_difference">Différence de montant</option><option value="date_difference">Différence de date</option>
        <option value="unknown_movement">Mouvement inconnu</option><option value="bank_fee">Frais bancaires</option>
        <option value="duplicate">Doublon suspecté</option><option value="other">Autre</option>
      </select></label>
      <label>Intitulé<input name="title" minLength={3} maxLength={180} required placeholder="Ex. frais de tenue de compte"/></label>
      <label className="cash-form-grid-wide">Détails<textarea name="details" minLength={3} maxLength={2000} required rows={3} placeholder="Décrivez le constat, les vérifications effectuées et les éléments attendus."/></label>
    </div>
    <Feedback state={state}/>
    <button className="quiet-button" type="submit" disabled={pending}>{pending?"Enregistrement…":"Ouvrir un dossier d’écart"}</button>
  </form>;
}

type ReconciliationDiscrepancy = { id:string; title:string; details:string; category:string; status:"open"|"resolved"|"dismissed"; resolution_note:string|null; created_at:string };
export function ResolveReconciliationDiscrepancyForm({organizationId,discrepancy}:{organizationId:string;discrepancy:ReconciliationDiscrepancy}) {
  const [state,action,pending]=useActionState(resolveReconciliationDiscrepancyAction,{});
  if(discrepancy.status!=="open") return <p className="cash-form-note">{discrepancy.status==="resolved"?"Résolu":"Classé sans écriture financière"} · {discrepancy.resolution_note}</p>;
  return <form action={action} className="cash-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="discrepancyId" value={discrepancy.id}/>
    <div className="cash-form-grid">
      <label>Décision<select name="status" defaultValue="resolved"><option value="resolved">Résolu après vérification</option><option value="dismissed">Classer sans suite</option></select></label>
      <label>Note de résolution<textarea name="resolutionNote" minLength={3} maxLength={2000} required rows={2} placeholder="Expliquez la décision et les vérifications effectuées."/></label>
    </div>
    <Feedback state={state}/>
    <button className="quiet-button" type="submit" disabled={pending}>{pending?"Validation…":"Enregistrer la décision"}</button>
  </form>;
}
