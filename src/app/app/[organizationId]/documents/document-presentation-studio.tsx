"use client";

import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import type { Template } from "@pdfme/common";
import {
  getDocumentTemplate,
  getDocumentTemplateCategory,
  getDocumentTemplates,
} from "@/lib/document-template-catalog";
import styles from "./document-presentation-studio.module.css";
import { DocumentOutputCenter } from "@/components/document-output-center";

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
  organizationLegalName: string | null;
  organizationEmail: string | null;
  organizationPhone: string | null;
  organizationAddress: string | null;
  documentType: string;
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

function formatDocumentDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));
}

export function DocumentPresentationStudio({ document, organizationId }: { document: DocumentPresentationData; organizationId: string }) {
  const category = getDocumentTemplateCategory(document.documentType);
  const templates = getDocumentTemplates(category);
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [customTemplate, setCustomTemplate] = useState<Template | null>(null);
  useEffect(() => {
    let active = true;
    fetch("/api/organizations/" + organizationId + "/document-templates", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (!active) return;
        const saved = payload?.templates?.find((item: { category?: string; template_id?: string; custom_template?: unknown }) => item.category === category);
        if (saved?.custom_template && typeof saved.custom_template === "object") {
          setCustomTemplate(saved.custom_template as Template);
        } else {
          setCustomTemplate(null);
          if (saved && getDocumentTemplate(category, saved.template_id)) setTemplateId(saved.template_id);
        }
      })
      .catch(() => undefined)
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [organizationId, category]);
  const exportCustomPdf = async () => {
    if (!customTemplate) return;
    try {
      const [{ generate }, schemas] = await Promise.all([import("@pdfme/generator"), import("@pdfme/schemas")]);
      const plugins = { text: schemas.text, image: schemas.image, signature: schemas.signature, qrcode: schemas.barcodes.qrcode, table: schemas.table };
      const values: Record<string, string> = {
        organization_name: document.organizationLegalName || document.organizationName,
        organization_legal_name: document.organizationLegalName || document.organizationName,
        organization_address: document.organizationAddress || "",
        organization_email: document.organizationEmail || "",
        organization_phone: document.organizationPhone || "",
        document_label: document.documentLabel,
        document_number: document.documentNumber,
        status: document.statusLabel,
        issue_date: formatDocumentDate(document.issueDate),
        due_date: formatDocumentDate(document.dueDate),
        contact_name: document.contactName || "",
        contact_email: document.contactEmail || "",
        contact_phone: document.contactPhone || "",
        contact_address: document.contactAddress || "",
        subtotal: document.subtotal,
        tax: document.tax,
        total: document.total,
        currency: document.currency,
        document_lines: document.lines.map((line) => `${line.description} · ${line.quantity} × ${line.unitPrice} · ${line.total}`).join("\n"),
        notes: document.notes || "",
      };
      for (const page of customTemplate.schemas) {
        for (const field of page) {
          const name = String(field.name);
          if (field.type === "table" && name === "document_lines") {
            values[name] = JSON.stringify(document.lines.map((line) => [line.description, line.quantity, line.unitPrice, line.taxRate, line.total]));
          } else if (!(name in values)) {
            values[name] = typeof field.content === "string" ? field.content : "";
          }
        }
      }
      const bytes = await generate({ template: customTemplate, inputs: [values], plugins });
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = `${document.documentNumber}-PACTORA.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
      setMessage("PDF généré avec le modèle personnalisé de votre organisation.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "La génération du PDF personnalisé a échoué.");
    }
  };

  const saveTemplate = async () => {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/organizations/" + organizationId + "/document-templates", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, templateId }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Sauvegarde impossible.");
      setMessage("Modèle partagé enregistré.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sauvegarde impossible.");
    } finally { setSaving(false); }
  };
  const template = getDocumentTemplate(category, templateId) ?? templates[0];

  if (!template) return null;

  const paperStyle = {
    "--paper-accent": template.accent,
    "--paper-muted": template.muted,
    "--paper-bg": template.paper,
  } as CSSProperties;

  return (
    <section className={styles.studio} aria-label="Studio de présentation du document">
      <div className={styles.toolbar}>
        <div>
          <p className={styles.eyebrow}>STUDIO DOCUMENTAIRE · {templates.length} MODÈLES</p>
          <h2>Présentation et impression</h2>
          <p className={styles.description}>Choisissez un modèle de cette catégorie. Les données commerciales restent inchangées.</p>
          <p className={styles.templateDescription}>{template.description}</p>
        </div>
        <div className={styles.actions}>
          <label>Modèle ({templates.length})
            <select value={template.id} onChange={(event) => setTemplateId(event.target.value)}>
              {templates.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </label>
          <button type="button" onClick={saveTemplate} disabled={saving || !loaded}>{saving ? "Enregistrement…" : "Enregistrer comme modèle partagé"}</button>
          <button type="button" onClick={() => window.print()}>Imprimer / PDF ↗</button>
          {customTemplate && <button type="button" onClick={() => void exportCustomPdf()}>Exporter mon modèle PDF</button>}
          <Link href={`/app/${organizationId}/template-studio`}>Créer un modèle PDF personnalisé ↗</Link>
        </div>
      </div>

      <article
        className={styles.paper}
        data-template-id={template.id}
        data-density={template.density}
        data-header={template.header}
        data-border={template.border}
        data-typography={template.typography}
        style={paperStyle}
      >
        <header className={styles.paperHeader}>
          <div className={styles.brandBlock}>
            <span className={styles.brandMark}>P</span>
            <div><strong>{document.organizationLegalName || document.organizationName}</strong><span>DOCUMENT COMMERCIAL</span>{document.organizationAddress && <small>{document.organizationAddress}</small>}{document.organizationEmail && <small>{document.organizationEmail}</small>}{document.organizationPhone && <small>{document.organizationPhone}</small>}</div>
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
      <div className={styles.actions}>
        <DocumentOutputCenter
          title={document.documentLabel}
          documentNumber={document.documentNumber}
          formatLabel="A4 · PDF"
          description="Le document commercial est prêt pour l’impression ou l’enregistrement PDF."
          preview={
            <article className={styles.paper} data-template-id={template.id} data-density={template.density} data-header={template.header} data-border={template.border} data-typography={template.typography} style={paperStyle}>
              <header className={styles.paperHeader}>
                <div className={styles.brandBlock}><span className={styles.brandMark}>P</span><div><strong>{document.organizationLegalName || document.organizationName}</strong><span>DOCUMENT COMMERCIAL</span>{document.organizationAddress && <small>{document.organizationAddress}</small>}</div></div>
                <div className={styles.documentHeading}><span>{document.documentLabel}</span><h3>{document.documentNumber}</h3><small>{document.statusLabel}</small></div>
              </header>
              <div className={styles.metaGrid}><div><span>DATE D’ÉMISSION</span><strong>{formatDocumentDate(document.issueDate)}</strong></div><div><span>ÉCHÉANCE</span><strong>{formatDocumentDate(document.dueDate)}</strong></div><div className={styles.recipient}><span>CLIENT / FOURNISSEUR</span><strong>{document.contactName ?? "Client non renseigné"}</strong></div></div>
              <div className={styles.tableWrap}><table className={styles.lines}><thead><tr><th>Désignation</th><th>Qté</th><th>Prix unitaire</th><th>Taxe</th><th>Total</th></tr></thead><tbody>{document.lines.map((line) => <tr key={line.id}><td>{line.description}</td><td>{line.quantity}</td><td>{line.unitPrice}</td><td>{line.taxRate}</td><td>{line.total}</td></tr>)}</tbody></table></div>
              <div className={styles.bottomGrid}><div className={styles.notes}><span>INFORMATIONS</span><p>{document.notes || document.sourceLabel || "Merci pour votre confiance."}</p></div><div className={styles.totals}><p><span>Sous-total</span><strong>{document.subtotal}</strong></p><p><span>Taxes</span><strong>{document.tax}</strong></p><p className={styles.grandTotal}><span>Total à payer</span><strong>{document.total}</strong></p><small>Montants exprimés en {document.currency}.</small></div></div>
              <footer className={styles.paperFooter}><span>{document.organizationName}</span><span>{document.documentNumber} · {document.currency}</span></footer>
            </article>
          }
        />
      </div>
      <p className={styles.disclaimer} role="status">{message || "Le modèle partagé s’applique aux documents de cette catégorie dans votre organisation."} Le modèle ne change ni les montants, ni le statut, ni l’historique.</p>
    </section>
  );
}
