"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import styles from "./atelier-commercial.module.css";

type Kind = "quote" | "invoice" | "credit";
type Line = { id: string; description: string; quantity: number; unitPrice: number; taxRate: number };
type SavedDocument = { id: string; kind: Kind; number: string; client: string; clientEmail: string; clientAddress: string; date: string; dueDate: string; notes: string; total: number; currency: string; status: string; lines: Line[] };
const STORAGE_KEY = "pactora-demo-sales-v1";
const makeLine = (): Line => ({ id: Math.random().toString(36).slice(2, 10), description: "", quantity: 1, unitPrice: 0, taxRate: 18 });
const money = (amount: number, currency: string) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: currency === "XOF" ? "XOF" : "EUR", maximumFractionDigits: currency === "XOF" ? 0 : 2 }).format(amount);
const today = () => new Date().toISOString().slice(0, 10);

export default function DemoCommercialWorkshop() {
  const [kind, setKind] = useState<Kind>("quote");
  const [client, setClient] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientAddress, setClientAddress] = useState("");
  const [currency, setCurrency] = useState("XOF");
  const [issueDate, setIssueDate] = useState(today());
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("Merci pour votre confiance.");
  const [lines, setLines] = useState<Line[]>([makeLine()]);
  const [saved, setSaved] = useState<SavedDocument[]>([]);
  const [notice, setNotice] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) setSaved(parsed as SavedDocument[]);
      }
    } catch { /* A corrupted local demo cache is safely ignored. */ }
    setLoaded(true);
  }, []);

  const subtotal = useMemo(() => lines.reduce((sum, line) => sum + Math.max(0, line.quantity) * Math.max(0, line.unitPrice), 0), [lines]);
  const tax = useMemo(() => lines.reduce((sum, line) => sum + Math.max(0, line.quantity) * Math.max(0, line.unitPrice) * Math.max(0, line.taxRate) / 100, 0), [lines]);
  const total = subtotal + tax;
  const documentLabel = kind === "quote" ? "Devis" : kind === "invoice" ? "Facture" : "Avoir";
  const referencePrefix = kind === "quote" ? "DEV" : kind === "invoice" ? "FAC" : "AVO";

  function updateLine(id: string, patch: Partial<Line>) {
    setLines((current) => current.map((line) => line.id === id ? { ...line, ...patch } : line));
  }

  function saveDocument() {
    if (!client.trim()) { setNotice("Ajoutez le nom du client avant d’enregistrer."); return; }
    const validLines = lines.filter((line) => line.description.trim() && line.quantity > 0 && line.unitPrice >= 0);
    if (!validLines.length) { setNotice("Ajoutez au moins une ligne avec une désignation."); return; }
    const nextNumber = String(saved.filter((item) => item.kind === kind).length + 1).padStart(4, "0");
    const record: SavedDocument = {
      id: "demo-" + Date.now().toString(36),
      kind,
      number: referencePrefix + "-DEMO-" + nextNumber,
      client: client.trim(),
      clientEmail: clientEmail.trim(),
      clientAddress: clientAddress.trim(),
      date: issueDate,
      dueDate,
      notes: notes.trim(),
      total: validLines.reduce((sum, line) => sum + line.quantity * line.unitPrice * (1 + line.taxRate / 100), 0),
      currency,
      status: "Brouillon",
      lines: validLines,
    };
    const nextSaved = [record, ...saved];
    setSaved(nextSaved);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSaved));
      setNotice(record.number + " enregistré dans ce navigateur uniquement. Aucun document réel n’a été émis.");
    } catch {
      setNotice(record.number + " ajouté à l’aperçu, mais le navigateur n’a pas pu conserver la sauvegarde locale. Exportez vos données avant de quitter.");
    }
  }

  function convertToInvoice(record: SavedDocument) {
    const nextNumber = String(saved.filter((item) => item.kind === "invoice").length + 1).padStart(4, "0");
    const invoice: SavedDocument = { ...record, id: "demo-" + Date.now().toString(36), kind: "invoice", number: "FAC-DEMO-" + nextNumber, date: today(), status: "Brouillon" };
    const nextSaved = [invoice, ...saved];
    setSaved(nextSaved);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSaved));
      setNotice(record.number + " a été converti en " + invoice.number + " dans la démo.");
    } catch {
      setNotice(invoice.number + " ajouté à l’aperçu, mais la sauvegarde locale a échoué. Exportez vos données avant de quitter.");
    }
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify({ application: "PACTORA demo", exportedAt: new Date().toISOString(), documents: saved }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "pactora-demo-documents.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main className={styles.frame}>
      <header className={styles.header}>
        <Link href="/demo" className={styles.brand}>PACTORA <span>ATELIER COMMERCIAL</span></Link>
        <div className={styles.headerActions}><span>MODE DÉMO · DONNÉES LOCALES</span><Link href="/demo">← Espace de démonstration</Link></div>
      </header>
      <div className={styles.intro}>
        <p className={styles.eyebrow}>DOCUMENTS COMMERCIAUX</p>
        <h1>Préparez un devis ou une facture.</h1>
        <p>Composez vos lignes, calculez les taxes, visualisez le document et imprimez-le en PDF depuis votre navigateur.</p>
        <div className={styles.warning}>Cet atelier est un bac à sable : il n’émet aucun document légal, n’envoie aucun e-mail et ne crée aucune écriture comptable.</div>
      </div>

      {notice ? <div className={styles.notice} role="status">{notice}<button type="button" onClick={() => setNotice("")}>Fermer</button></div> : null}

      <div className={styles.layout}>
        <section className={styles.editor}>
          <div className={styles.sectionTitle}><div><p className={styles.eyebrow}>01 · PARAMÈTRES</p><h2>Votre document</h2></div></div>
          <div className={styles.kindSwitch}>
            <button className={kind === "quote" ? styles.selected : ""} onClick={() => setKind("quote")} type="button">Devis</button>
            <button className={kind === "invoice" ? styles.selected : ""} onClick={() => setKind("invoice")} type="button">Facture</button>
            <button className={kind === "credit" ? styles.selected : ""} onClick={() => setKind("credit")} type="button">Avoir</button>
          </div>
          <div className={styles.fields}>
            <label>Nom du client<input value={client} onChange={(event) => setClient(event.target.value)} placeholder="Entreprise ou particulier" maxLength={120}/></label>
            <label>E-mail du client<input type="email" value={clientEmail} onChange={(event) => setClientEmail(event.target.value)} placeholder="client@exemple.com"/></label>
            <label className={styles.full}>Adresse du client<textarea value={clientAddress} onChange={(event) => setClientAddress(event.target.value)} rows={2} placeholder="Adresse, ville, pays"/></label>
            <label>Devise<select value={currency} onChange={(event) => setCurrency(event.target.value)}><option value="XOF">Franc CFA (XOF)</option><option value="EUR">Euro (EUR)</option></select></label>
            <label>Date d’émission<input type="date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)}/></label>
            <label>Date d’échéance / validité<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)}/></label>
          </div>

          <div className={styles.sectionTitle}><div><p className={styles.eyebrow}>02 · LIGNES</p><h2>Produits et services</h2></div><button className={styles.secondary} type="button" onClick={() => setLines((current) => [...current, makeLine()])}>＋ Ajouter une ligne</button></div>
          <div className={styles.lineList}>
            {lines.map((line, index) => (
              <div className={styles.line} key={line.id}>
                <div className={styles.lineHeading}><strong>Ligne {index + 1}</strong><button type="button" aria-label="Supprimer cette ligne" onClick={() => setLines((current) => current.length > 1 ? current.filter((item) => item.id !== line.id) : current)}>Supprimer</button></div>
                <label>Désignation<input value={line.description} onChange={(event) => updateLine(line.id, { description: event.target.value })} placeholder="Prestation, article, service…"/></label>
                <div className={styles.lineFields}>
                  <label>Quantité<input type="number" min="0.01" step="0.01" value={line.quantity} onChange={(event) => updateLine(line.id, { quantity: Number(event.target.value) })}/></label>
                  <label>Prix unitaire<input type="number" min="0" step="1" value={line.unitPrice} onChange={(event) => updateLine(line.id, { unitPrice: Number(event.target.value) })}/></label>
                  <label>TVA (%)<input type="number" min="0" max="100" step="0.1" value={line.taxRate} onChange={(event) => updateLine(line.id, { taxRate: Number(event.target.value) })}/></label>
                </div>
                <div className={styles.lineTotal}>Total ligne <strong>{money(line.quantity * line.unitPrice * (1 + line.taxRate / 100), currency)}</strong></div>
              </div>
            ))}
          </div>
          <label className={styles.notes}>Notes et conditions<textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Conditions de paiement, délais, observations…"/></label>
          <div className={styles.actions}>
            <button className={styles.primary} type="button" onClick={saveDocument}>Enregistrer le brouillon</button>
            <button className={styles.secondary} type="button" onClick={() => window.print()}>Imprimer / PDF</button>
            <button className={styles.secondary} type="button" onClick={exportJson}>Exporter les données</button>
          </div>
        </section>

        <section className={styles.preview}>
          <div className={styles.previewTop}><p className={styles.eyebrow}>03 · APERÇU A4</p><span>BROUILLON DE DÉMONSTRATION</span></div>
          <article className={styles.paper} id="sales-paper">
            <div className={styles.paperBrand}><strong>PACTORA</strong><span>GESTION PROFESSIONNELLE</span></div>
            <div className={styles.paperTitle}><div><p>{documentLabel}</p><h2>{referencePrefix}-DEMO-0001</h2></div><span className={styles.draftStamp}>BROUILLON</span></div>
            <div className={styles.paperMeta}><div><small>ÉMETTEUR</small><strong>Votre entreprise</strong><span>Complétez votre profil dans PACTORA</span></div><div><small>DESTINATAIRE</small><strong>{client || "Nom du client"}</strong><span>{clientEmail || "E-mail du client"}</span><span>{clientAddress || "Adresse du client"}</span></div></div>
            <div className={styles.dates}><span>Date : <strong>{issueDate || "—"}</strong></span><span>{kind === "quote" ? "Valable jusqu’au" : "Échéance"} : <strong>{dueDate || "—"}</strong></span></div>
            <table className={styles.paperTable}><thead><tr><th>DÉSIGNATION</th><th>QTÉ</th><th>PRIX U.</th><th>TVA</th><th>TOTAL</th></tr></thead><tbody>
              {lines.map((line) => <tr key={line.id}><td>{line.description || "Désignation"}</td><td>{line.quantity}</td><td>{money(line.unitPrice, currency)}</td><td>{line.taxRate}%</td><td>{money(line.quantity * line.unitPrice * (1 + line.taxRate / 100), currency)}</td></tr>)}
            </tbody></table>
            <div className={styles.totals}><div><span>Sous-total HT</span><strong>{money(subtotal, currency)}</strong></div><div><span>Taxes</span><strong>{money(tax, currency)}</strong></div><div className={styles.grandTotal}><span>Total TTC</span><strong>{money(total, currency)}</strong></div></div>
            <div className={styles.paperNotes}><small>NOTES ET CONDITIONS</small><p>{notes || "—"}</p></div>
            <footer className={styles.paperFooter}>Document de démonstration non contractuel · Généré avec PACTORA</footer>
          </article>
          <div className={styles.summary}><div><span>Sous-total</span><strong>{money(subtotal, currency)}</strong></div><div><span>Taxes estimées</span><strong>{money(tax, currency)}</strong></div><div><span>Total TTC</span><strong>{money(total, currency)}</strong></div></div>
        </section>
      </div>

      <section className={styles.history}>
        <div className={styles.sectionTitle}><div><p className={styles.eyebrow}>04 · HISTORIQUE LOCAL</p><h2>Vos brouillons de démonstration</h2></div><span>{saved.length} document(s)</span></div>
        {saved.length ? <div className={styles.savedList}>{saved.map((record) => <article className={styles.savedRow} key={record.id}><div><strong>{record.number}</strong><span>{record.kind === "quote" ? "Devis" : record.kind === "invoice" ? "Facture" : "Avoir"} · {record.client}</span><small>{record.clientEmail || "Sans e-mail"} · {record.dueDate ? `Échéance ${record.dueDate}` : "Sans échéance"}</small></div><strong>{money(record.total, record.currency)}</strong><span className={styles.status}>{record.status}</span>{record.kind === "quote" ? <button type="button" onClick={() => convertToInvoice(record)}>Convertir en facture</button> : null}</article>)}</div> : <p className={styles.empty}>Aucun brouillon enregistré. Créez votre premier devis ou votre première facture.</p>}
      </section>
      <footer className={styles.footer}><span>PACTORA · ATELIER COMMERCIAL</span><Link href="/demo">Retour à la démo principale ↗</Link></footer>
    </main>
  );
}
