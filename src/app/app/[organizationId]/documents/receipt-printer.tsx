"use client";

import { useState } from "react";
import styles from "./receipt-printer.module.css";
import { DocumentOutputCenter } from "@/components/document-output-center";

export type ReceiptPrinterLine = { label: string; amount: string; quantity?: string };

export function ReceiptPrinter({
  title,
  subtitle,
  documentNumber,
  issueDate,
  items,
  subtotal,
  tax,
  total,
  footer = "Merci pour votre confiance.",
}: {
  title: string;
  subtitle: string;
  documentNumber: string;
  issueDate: string;
  items: ReceiptPrinterLine[];
  subtotal: string;
  tax: string;
  total: string;
  footer?: string;
}) {
  const [printing, setPrinting] = useState(false);
  const [torn, setTorn] = useState(false);

  function printReceipt() {
    setTorn(false);
    setPrinting(true);
    window.setTimeout(() => { setPrinting(false); window.print(); }, 1450);
  }

  return (
    <section className={styles.stage} aria-label="Aperçu du reçu thermique">
      <div className={styles.printer}>
        <div className={styles.brand}><span className={styles.light} /> PACTORA PRINT</div>
        <div className={styles.slot}><span /></div>
        <div className={styles.controls}><span>THERMAL / 80 MM</span><span className={styles.status}>{printing ? "IMPRESSION…" : torn ? "PRÊT" : "EN ATTENTE"}</span></div>
      </div>
      {!torn && (
        <article className={`${styles.paper} ${printing ? styles.printing : ""}`}>
          <div className={styles.paperTop} />
          <header className={styles.receiptHeader}>
            <strong>{title}</strong>
            <span>{subtitle}</span>
            <span>DOCUMENT {documentNumber}</span>
            <span>{issueDate}</span>
          </header>
          <div className={styles.rule} />
          <div className={styles.items}>
            {items.map((item, index) => (
              <div className={styles.item} key={index}>
                <span>{item.quantity ? `${item.quantity} × ` : ""}{item.label}</span>
                <strong>{item.amount}</strong>
              </div>
            ))}
          </div>
          <div className={styles.rule} />
          <div className={styles.totalRow}><span>Sous-total</span><span>{subtotal}</span></div>
          <div className={styles.totalRow}><span>Taxes</span><span>{tax}</span></div>
          <div className={styles.grandTotal}><span>TOTAL</span><strong>{total}</strong></div>
          <div className={styles.barcode} aria-label="Code-barres décoratif"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
          <footer>{footer}</footer>
          <div className={styles.paperBottom} />
        </article>
      )}
      {torn && <div className={styles.tornMessage}>Reçu détaché. Prêt pour la prochaine impression.</div>}
      <div className={styles.actions}>
        <button type="button" onClick={printReceipt} disabled={printing}>{printing ? "Impression en cours…" : "Lancer l’impression"}</button>
        <button type="button" className={styles.secondary} onClick={() => setTorn(true)} disabled={torn || printing}>Détacher le reçu</button>
        {torn && <button type="button" className={styles.secondary} onClick={() => setTorn(false)}>Réafficher le reçu</button>}
      </div>
      <DocumentOutputCenter
        title={title}
        documentNumber={documentNumber}
        formatLabel="Ticket thermique · 80 mm"
        defaultOutputFormat="ticket80"
        description="Prévisualisez votre reçu puis lancez l’impression ou enregistrez-le en PDF."
        preview={
          <article className={styles.paper}>
            <header className={styles.receiptHeader}><strong>{title}</strong><span>{subtitle}</span><span>DOCUMENT {documentNumber}</span><span>{issueDate}</span></header>
            <div className={styles.rule}/>
            <div className={styles.items}>{items.map((item,index)=><div className={styles.item} key={index}><span>{item.quantity ? item.quantity + " × " : ""}{item.label}</span><strong>{item.amount}</strong></div>)}</div>
            <div className={styles.rule}/>
            <div className={styles.totalRow}><span>Sous-total</span><span>{subtotal}</span></div>
            <div className={styles.totalRow}><span>Taxes</span><span>{tax}</span></div>
            <div className={styles.grandTotal}><span>TOTAL</span><strong>{total}</strong></div>
            <footer>{footer}</footer>
          </article>
        }
      />
      <p className={styles.hint}>Aperçu thermique interactif · l’impression réelle utilise la boîte de dialogue du navigateur.</p>
    </section>
  );
}
