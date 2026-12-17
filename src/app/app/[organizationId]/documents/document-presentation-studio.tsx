"use client";

import { useState } from "react";
import { documentPresentationThemes, type DocumentPresentationTheme } from "@/lib/document-presentation";
import styles from "./document-presentation-studio.module.css";

export interface PresentationLine {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  total: string;
}

export interface DocumentPresentationData {
  organizationName: string;
  documentNumber: string;
  documentLabel: string;
  statusLabel: string;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactAddress: string | null;
  lines: PresentationLine[];
  subtotal: string;
  tax: string;
  total: string;
  notes: string | null;
  sourceLabel: string | null;
}

function formatDocumentDate(value: string | null) {\n  if (!value) return "—";\n  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));\n}\n\nexport function DocumentPresentationStudio({ document }: { document: DocumentPresentationData }) {
  const [theme, setTheme] = useState<DocumentPresentationTheme>("classic");

  return (
    <section className={styles.studio} aria-label="Studio de présentation du document">
      <div className={styles.toolbar}>
        <div>
          <p className={styles.eyebrow}>STUDIO DOCUMENTAIRE</p>
          <h2>Présentation et impression</h2>
          <p className={styles.description}>Changez le style sans modifier les données commerciales enregistrées.</p>
        </div>
        <div className={styles.actions}>
          <label>Modèle
            <select value={theme} onChange={(event) => setTheme(event.target.value as DocumentPresentationTheme)}>
              {documentPresentationThemes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => window.print()}>Imprimer / PDF ↗</button>
        </div>
      </div>

      <article className={`${styles.paper} ${styles[theme]}`} data-document-theme={theme}>
        <header className={styles.paperHeader}>
          <div className={styles.brandBlock}>
            <span className={styles.brandMark}>P</span>
            <div><strong>{document.organizationName}</strong><span>DOCUMENT COMMERCIAL</span></div>
          </div>
          <div className={styles.documentHeading}>
            <span>{document.documentLabel}</span>
            <h3>{document.documentNumber}</h3>
            <small>{document.statusLabel}</small>
          </div>
        </header>

        <div className={styles.metaGrid}>
          <div><span>DATE D’ÉMISSION</span><strong>{formatDocumentDate(document.issueDate)}</strong></div>
          <div><span>ÉCHÉANCE</span><strong>{formatDocumentDate(document.dueDate)}</strong></div>
          <div className={styles.recipient}>
            <span>CLIENT / FOURNISSEUR</span>
            <strong>{document.contactName ?? "Client non renseigné"}</strong>
            {document.contactEmail && <small>{document.contactEmail}</small>}
            {document.contactPhone && <small>{document.contactPhone}</small>}
            {document.contactAddress && <small>{document.contactAddress}</small>}
          </div>
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.lines}>
            <thead><tr><th>Désignation</th><th>Qté</th><th>Prix unitaire</th><th>Taxe</th><th>Total</th></tr></thead>
            <tbody>
              {document.lines.map((line) => (
                <tr key={line.id}>
                  <td>{line.description}</td><td>{line.quantity}</td><td>{line.unitPrice}</td><td>{line.taxRate}</td><td>{line.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={styles.bottomGrid}>
          <div className={styles.notes}>
            <span>INFORMATIONS</span>
            {document.sourceLabel && <p>{document.sourceLabel}</p>}
            {document.notes && <p>{document.notes}</p>}
            {!document.sourceLabel && !document.notes && <p>Merci pour votre confiance.</p>}
          </div>
          <div className={styles.totals}>
            <p><span>Sous-total</span><strong>{document.subtotal}</strong></p>
            <p><span>Taxes</span><strong>{document.tax}</strong></p>
            <p className={styles.grandTotal}><span>Total à payer</span><strong>{document.total}</strong></p>
            <small>Montants exprimés en {document.currency}.</small>
          </div>
        </div>

        <footer className={styles.paperFooter}>
          <span>{document.organizationName}</span>
          <span>{document.documentNumber} · {document.currency}</span>
        </footer>
      </article>
      <p className={styles.disclaimer}>Le choix du modèle agit uniquement sur l’affichage et l’impression. Il ne change ni les montants, ni le statut, ni l’historique du document.</p>
    </section>
  );
}
