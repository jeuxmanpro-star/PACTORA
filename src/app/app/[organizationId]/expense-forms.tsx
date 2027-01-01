"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useActionState, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { currencyFractionDigits } from "@/lib/money";
import { extractReceiptData, formatReceiptAmountInput, getReceiptAmountSuggestion, type ReceiptExtraction } from "@/lib/receipt-extraction";
import { approveExpenseAction, createExpenseAction, recordExpensePaymentAction } from "./expense-actions";

const ReceiptImagePreprocessor = dynamic(
  () => import("./receipt-image-preprocessor").then((module) => module.ReceiptImagePreprocessor),
  { ssr: false, loading: () => <p role="status">Chargement de l’atelier de préparation du reçu…</p> },
);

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

export function ExpenseCreateForm({ organizationId, currency, today, suppliers, initialValues, initialEvidenceFile }: {
  organizationId: string;
  currency: string;
  today: string;
  suppliers: { id: string; display_name: string }[];
  initialValues?: ExpenseFormInitialValues;
  initialEvidenceFile?: File;
}) {
  const digits = currencyFractionDigits(currency);
  const [lines, setLines] = useState<Line[]>(() => initialValues?.lines?.length
    ? initialValues.lines
    : [{ description: "", quantity: "1", unitPrice: "", taxRate: "0" }]);
  const [description, setDescription] = useState(initialValues?.description ?? "");
  const [issueDate, setIssueDate] = useState(initialValues?.issueDate ?? today);
  const [supplierContactId, setSupplierContactId] = useState(initialValues?.supplierContactId ?? "");
  const [notes, setNotes] = useState(initialValues?.notes ?? "");
  const [receiptImageForPrep, setReceiptImageForPrep] = useState<File | null>(null);
  const sourceEvidenceInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!initialEvidenceFile || !sourceEvidenceInputRef.current) return;
    const transfer = new DataTransfer();
    transfer.items.add(initialEvidenceFile);
    sourceEvidenceInputRef.current.files = transfer.files;
  }, [initialEvidenceFile]);
  const [ocrStatus, setOcrStatus] = useState("");
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [ocrResult, setOcrResult] = useState<ReceiptExtraction | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [receiptPdf, setReceiptPdf] = useState<File | null>(null);
  const [pdfPages, setPdfPages] = useState(0);
  const [pdfPageNumber, setPdfPageNumber] = useState(1);
  const [pdfSource, setPdfSource] = useState<"pdf_text" | "ocr" | null>(null);
  const [pdfApplied, setPdfApplied] = useState(false);
  const [error, setError] = useState("");
  const [state, action, pending] = useActionState(createExpenseAction, {});
  const serialized = useMemo(() => JSON.stringify(lines.map((line) => ({
    description: line.description, quantity: Number(line.quantity),
    unit_price_minor: toMinor(line.unitPrice, digits), tax_rate: Number(line.taxRate),
  }))), [lines, digits]);
  function update(index: number, patch: Partial<Line>) {
    setLines(current => current.map((line, i) => i === index ? { ...line, ...patch } : line));
  }
  function applyReceiptSuggestions(parsed: ReceiptExtraction, source: "ocr" | "pdf_text" = "ocr") {
      const matchingSupplier = suppliers.find((supplier) =>
        supplier.display_name.trim().toLocaleLowerCase() === parsed.merchant?.value.trim().toLocaleLowerCase()
      );
      if (parsed.merchant) {
        setDescription("Achat auprès de " + parsed.merchant.value);
        if (matchingSupplier) setSupplierContactId(matchingSupplier.id);
      }
      if (parsed.date) setIssueDate(parsed.date.value);
      const currencyMatches = parsed.currency.value === currency;
      const amountSuggestion = currencyMatches ? getReceiptAmountSuggestion(parsed, source) : null;
      if (amountSuggestion) {
        setLines([{
          description: parsed.merchant ? "Achat · " + parsed.merchant.value : "Achat selon reçu importé",
          quantity: "1",
          unitPrice: formatReceiptAmountInput(amountSuggestion.amountMinor, currency),
          taxRate: amountSuggestion.taxRate,
        }]);
      }
      const evidence = [
        pdfSource ? "Page PDF analysée : " + pdfPageNumber : "",
        parsed.receiptNumber ? "Référence du justificatif : " + parsed.receiptNumber.value : "",
        parsed.totalMinor ? "Total détecté : " + formatReceiptAmountInput(parsed.totalMinor.value, parsed.currency.value) + " " + parsed.currency.value : "",
        "Texte du justificatif à vérifier :\n" + parsed.rawText.trim().slice(0, 3000),
      ].filter(Boolean).join("\n");
      setNotes((current) => [current.trim(), evidence].filter(Boolean).join("\n\n").slice(0, 5000));
  }

  async function selectReceiptPdf(file: File) {
    setReceiptPdf(null); setPdfPages(0); setPdfPageNumber(1); setPdfSource(null); setPdfApplied(false);
    setOcrResult(null); setOcrProgress(null); setOcrBusy(true);
    setOcrStatus("Ouverture du PDF…");
    try {
      const { getReceiptPdfPageCount } = await import("@/lib/receipt-pdf-import");
      const count = await getReceiptPdfPageCount(file);
      setReceiptPdf(file); setPdfPages(count);
      setOcrStatus(`PDF chargé : ${count} page(s). Choisissez la page du justificatif à analyser. Les autres pages ne seront pas additionnées.`);
    } catch (cause) {
      setOcrStatus(cause instanceof Error ? cause.message : "Impossible d’ouvrir ce PDF. Vous pouvez saisir la dépense manuellement.");
    } finally { setOcrBusy(false); }
  }

  async function analyzeReceiptPdf() {
    if (!receiptPdf || ocrBusy) return;
    setOcrBusy(true); setOcrResult(null); setPdfSource(null); setPdfApplied(false);
    setOcrStatus(`Analyse de la page ${pdfPageNumber}…`);
    try {
      const { readReceiptPdfPage } = await import("@/lib/receipt-pdf-import");
      const page = await readReceiptPdfPage(receiptPdf, pdfPageNumber, setOcrStatus);
      setOcrResult(page.text.trim() ? extractReceiptData(page.text.split(/\r?\n/), currency, page.confidence) : null);
      setPdfSource(page.text.trim() ? page.source : null);
      setOcrStatus(page.text.trim()
        ? `Page ${page.pageNumber} analysée ${page.source === "pdf_text" ? "par extraction directe du texte" : "par OCR"}. Vérifiez les suggestions, puis choisissez de les reprendre. Aucun champ n’a été remplacé.`
        : "Aucun texte détecté sur cette page. Choisissez une autre page ou saisissez les informations manuellement.");
    } catch (cause) {
      setOcrStatus(cause instanceof Error ? cause.message : "La lecture du PDF a échoué. Vous pouvez saisir la dépense manuellement.");
    } finally { setOcrBusy(false); }
  }

  async function scanReceipt(file: File | undefined) {
    if (!file) return;
    if (file.type === "application/pdf") { await selectReceiptPdf(file); return; }
    if (!file.type.startsWith("image/")) { setOcrStatus("Choisissez un reçu JPG, PNG, WebP ou un PDF."); return; }
    if (file.size > 6 * 1024 * 1024) { setOcrStatus("Justificatif trop volumineux : 6 Mo maximum pour l’archivage sécurisé."); return; }
    setOcrBusy(true);
    setOcrProgress(0);
    setOcrStatus("Préparation du moteur de reconnaissance…");
    setOcrResult(null);
    let worker: Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>> | undefined;
    try {
      const { createWorker } = await import("tesseract.js");
      worker = await createWorker("fra+eng", 1, {
        logger: (message) => {
          if (message.status === "recognizing text") {
            const progress = Math.round(message.progress * 100);
            setOcrProgress(progress);
            setOcrStatus("Lecture du reçu… " + progress + "%");
          }
        },
      });
      const { data } = await worker.recognize(file, {}, { blocks: true });
      // Tesseract's public Page typings differ between worker builds. Use the
      // stable plain-text result rather than depending on an internal block tree.
      const ocrLines = data.text.split(/\r?\n/);
      const parsed = extractReceiptData(ocrLines, currency, data.confidence);
      setOcrResult(parsed);
      applyReceiptSuggestions(parsed);
      const currencyMatches = parsed.currency.value === currency;
      const detected = [parsed.merchant, parsed.date, parsed.totalMinor].filter(Boolean).length;
      const ocrConfidence = parsed.ocrConfidence ?? 0;
      setOcrStatus(!currencyMatches
        ? "Attention : le reçu semble être en " + parsed.currency.value + " alors que l’organisation utilise " + currency + ". Aucun montant n’a été repris automatiquement ; vérifiez la devise et saisissez le montant converti si nécessaire."
        : ocrConfidence < 65
          ? "Lecture peu fiable (" + Math.round(ocrConfidence) + " %). Aucun montant n’a été prérempli automatiquement. Améliorez la photo ou corrigez les champs manuellement."
          : detected >= 2
          ? "Lecture terminée. Vérifiez chaque champ et le texte reconnu avant d’enregistrer."
          : "Lecture partielle. Corrigez les champs manuellement : le reçu est peut-être flou ou dans un format non reconnu.");
    } catch {
      setOcrStatus("La lecture a échoué. Vous pouvez saisir la dépense manuellement.");
    } finally {
      if (worker) await worker.terminate().catch(() => undefined);
      setOcrBusy(false);
    }
  }

  function validate(event: FormEvent<HTMLFormElement>) {
    if (lines.some(line => !line.description.trim() || !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0 || toMinor(line.unitPrice, digits) === null || !Number.isFinite(Number(line.taxRate)) || Number(line.taxRate) < 0 || Number(line.taxRate) > 100)) {
      event.preventDefault(); setError("Vérifiez chaque ligne : description, quantité, prix et taxe (0 à 100 %)."); return;
    }
    setError("");
  }
  return <form action={action} onSubmit={validate} className="expense-form">
    <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="currency" value={currency}/><input type="hidden" name="lines" value={serialized}/>
    <section className="expense-receipt-import" aria-label="Lecture automatique d'un reçu">
      <div><small>IMPORT INTELLIGENT</small><h3>Lire un reçu avec l’appareil</h3><p>Choisissez une photo ou un PDF. Analysez une seule page à la fois et vérifiez les suggestions ; rien n’est enregistré sans votre validation.</p></div>
      <label>Photo ou PDF du justificatif (facultatif)<input ref={sourceEvidenceInputRef} type="file" name="sourceEvidence" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={ocrBusy||pending} onChange={event=>{
        const file=event.currentTarget.files?.[0];
        setReceiptPdf(null);setPdfPages(0);setPdfSource(null);setPdfApplied(false);setOcrResult(null);setOcrProgress(null);
        if(!file){setReceiptImageForPrep(null);setOcrStatus("");return;}
        if(file.type==="application/pdf"){setReceiptImageForPrep(null);void scanReceipt(file);return;}
        if(!file.type.startsWith("image/")){setReceiptImageForPrep(null);void scanReceipt(file);return;}
        if(file.size>6*1024*1024){setReceiptImageForPrep(null);setOcrStatus("Justificatif trop volumineux : 6 Mo maximum.");return;}
        setReceiptImageForPrep(file);setOcrResult(null);setOcrProgress(null);
        setOcrStatus("Photo chargée. Redressez et améliorez le reçu, puis appliquez le résultat pour lancer la lecture.");
      }}/></label>
      {receiptPdf && <div className="expense-form-grid">
        <label>Page du PDF à analyser<select value={pdfPageNumber} disabled={ocrBusy || pending} onChange={event => {
          setPdfPageNumber(Number(event.target.value));setOcrResult(null);setPdfSource(null);setPdfApplied(false);
          setOcrStatus("Nouvelle page choisie. Lancez son analyse ; les champs existants ne seront pas remplacés.");
        }}>{Array.from({ length: pdfPages }, (_, index) => <option key={index + 1} value={index + 1}>Page {index + 1} sur {pdfPages}</option>)}</select></label>
        <button type="button" className="quiet-button" disabled={ocrBusy || pending} onClick={() => void analyzeReceiptPdf()}>{ocrBusy ? "Analyse…" : "Analyser cette page"}</button>
        <small>Un PDF de plusieurs reçus ne devient pas une seule dépense. Seule la page choisie est analysée ; le fichier original complet reste joint. PDF protégé : utilisez une copie déverrouillée. 50 pages maximum.</small>
      </div>}
      {receiptImageForPrep&&<div className="expense-receipt-preprocessor">
        <strong>Préparer la photo avant lecture</strong>
        <p>Corrigez la perspective, recadrez et améliorez le contraste. Le document original reste celui qui sera archivé comme justificatif.</p>
        <ReceiptImagePreprocessor
          key={receiptImageForPrep.name+":"+receiptImageForPrep.size+":"+receiptImageForPrep.lastModified}
          file={receiptImageForPrep}
          onApply={({blob,type})=>{
            const outputType=type||"image/png";
            const extension=outputType==="image/jpeg"?"jpg":outputType==="image/webp"?"webp":"png";
            void scanReceipt(new File([blob],"receipt-prepared."+extension,{type:outputType}));
          }}
          onError={()=>setOcrStatus("La préparation de l’image a échoué. Essayez une autre photo ou saisissez les données manuellement.")}
        />
        <small>La version redressée sert uniquement à l’OCR. Le fichier d’origine reste joint à la dépense.</small>
      </div>}
      <small>Le fichier original sera joint automatiquement à la dépense et conservé dans le coffre privé. JPG, PNG, WebP ou PDF · 6 Mo maximum.</small>
      {ocrProgress!==null&&<progress max="100" value={ocrProgress} aria-label="Progression de la lecture"/>}
      {ocrStatus&&<p role={ocrBusy?"status":"status"}>{ocrStatus}</p>}
      {ocrResult&&<div className="expense-receipt-results">
        <strong>Suggestions détectées — vérification requise</strong>
        <ul>
          <li>{pdfSource === "pdf_text" ? "Source : texte intégré au PDF (aucun score OCR)" : <>Confiance OCR : {ocrResult.ocrConfidence === null ? "Indisponible" : Math.round(ocrResult.ocrConfidence) + " %"}</>}</li>
          <li>Commerçant : {ocrResult.merchant ? <>{ocrResult.merchant.value} · ligne {Math.round(ocrResult.merchant.confidence * 100)} %</> : "Non détecté"}</li>
          <li>Date : {ocrResult.date ? <>{ocrResult.date.value} · ligne {Math.round(ocrResult.date.confidence * 100)} %</> : "Non détectée"}</li>
          <li>Référence : {ocrResult.receiptNumber ? <>{ocrResult.receiptNumber.value} · ligne {Math.round(ocrResult.receiptNumber.confidence * 100)} %</> : "Non détectée"}</li>
          <li>Total : {ocrResult.totalMinor ? <>{formatReceiptAmountInput(ocrResult.totalMinor.value,ocrResult.currency.value)} {ocrResult.currency.value} · ligne {Math.round(ocrResult.totalMinor.confidence * 100)} %</> : "Non détecté"}</li>
        </ul>
        {pdfSource && <div>
          <p>Les valeurs détectées restent des propositions. La devise doit correspondre à celle de l’organisation ; les totaux incohérents ou peu fiables ne sont pas repris.</p>
          <button type="button" className="quiet-button" disabled={pdfApplied || pending} onClick={() => {
            applyReceiptSuggestions(ocrResult, pdfSource);setPdfApplied(true);
            const amount = ocrResult.currency.value === currency ? getReceiptAmountSuggestion(ocrResult, pdfSource) : null;
            setOcrStatus(amount ? "Suggestions reprises. Vérifiez la date, les lignes et les taxes avant d’enregistrer." : "Informations et texte repris. Aucun montant fiable dans la devise de l’organisation : saisissez le montant manuellement.");
          }}>{pdfApplied ? "Suggestions reprises" : "Utiliser les suggestions de cette page"}</button>
        </div>}
        {ocrResult.items.length > 0 && <div className="expense-receipt-items">
          <strong>Articles candidats détectés ({ocrResult.items.length})</strong>
          <p>Ces lignes proviennent du texte réel du reçu. Elles restent à confirmer : l’OCR peut confondre une quantité, une référence ou un prix.</p>
          <ul>{ocrResult.items.map((item, index) => <li key={index}><span>{item.value.description}<small>Confiance de la ligne : {Math.round(item.confidence * 100)} %</small></span><strong>{formatReceiptAmountInput(item.value.amountMinor, ocrResult.currency.value)} {ocrResult.currency.value}</strong></li>)}</ul>
          <button type="button" className="quiet-button" disabled={ocrResult.currency.value !== currency || ocrResult.currency.confidence < 0.8} onClick={() => setLines(current => [...current.filter(line => line.description.trim() || line.unitPrice.trim()), ...ocrResult.items.map(item => ({ description: item.value.description, quantity: "1", unitPrice: formatReceiptAmountInput(item.value.amountMinor, currency), taxRate: "0" }))].slice(0, 100))}>Ajouter les articles aux lignes (à vérifier)</button>
          {ocrResult.currency.value !== currency && <small>Devise différente : conversion manuelle requise avant ajout.</small>}
        </div>}
        <details><summary>Voir le texte reconnu</summary><pre>{ocrResult.rawText}</pre></details>
      </div>}
    </section>
    <div className="expense-form-grid">
      <label>Intitulé de la dépense<input name="description" value={description} onChange={event=>setDescription(event.target.value)} required minLength={2} maxLength={240} placeholder="Ex. Achat de fournitures de bureau"/></label>
      <label>Catégorie<select name="category" defaultValue={initialValues?.category ?? "supplies"}>{categories.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Fournisseur (facultatif)<select name="supplierContactId" value={supplierContactId} onChange={event=>setSupplierContactId(event.target.value)}><option value="">Aucun fournisseur lié</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.display_name}</option>)}</select></label>
      <label>Date de dépense<input type="date" name="issueDate" value={issueDate} onChange={event=>setIssueDate(event.target.value)} required/></label>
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
    <label className="expense-notes">Notes<textarea name="notes" value={notes} onChange={event=>setNotes(event.target.value)} maxLength={5000} rows={3} placeholder="Référence interne, contexte ou observations…"/></label>
    {error&&<p className="auth-error" role="alert">{error}</p>}{state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}{state.expenseId&&<> · <Link href={"/app/"+organizationId+"/expenses/"+state.expenseId}>Ouvrir la dépense</Link></>}</p>}
    <button className="expense-submit" type="submit" disabled={pending || ocrBusy}>{pending?"Enregistrement…":"Enregistrer la dépense"}</button>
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
