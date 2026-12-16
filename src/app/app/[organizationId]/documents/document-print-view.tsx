import type { CSSProperties } from "react";
import { formatMinorAmount } from "@/lib/money";
import type { DocumentKind, DocumentTemplate } from "@/lib/document-design";
import styles from "./document-print-view.module.css";

type PrintOrganization = {
  name: string; legal_name: string | null; contact_email: string | null; contact_phone: string | null;
  address_line1: string | null; address_line2: string | null; city: string | null; region: string | null;
  postal_code: string | null; country_code: string; currency_code: string;
};
type PrintContact = { display_name: string; email: string | null; phone: string | null; tax_identifier: string | null; address: string | null } | null;
type PrintDocument = {
  id: string; document_number: string; document_type: DocumentKind; status: string; issue_date: string;
  due_date: string | null; currency: string; subtotal_minor: number | string; tax_minor: number | string;
  total_minor: number | string; notes: string | null;
};
type PrintLine = { id: string; description: string; quantity: number | string; unit_price_minor: number | string; tax_rate: number | string; line_total_minor: number | string };
type PrintPayment = { id: string; amount_minor: number | string; currency: string; payment_date: string; method: string; reference: string | null };
type ReceiptPayment = PrintPayment & { balance_minor?: string; invoice_number: string; receipt_number?: string };
type ContractPrintDetails = {
  title: string; contractType: string; status: string; startDate: string | null; endDate: string | null;
  valueMinor: string | null; obligations: Array<{ id: string; title: string; type: string; status: string; dueDate: string | null; amountMinor: string | null; currency: string | null }>;
};
function parseTableBlock(content: string) {
  return content.split(/\r?\n/).filter((line) => line.trim()).slice(0, 30).map((line) => line.split("|").slice(0, 8).map((cell) => cell.trim()));
}

export function DocumentPrintView({
  organization, contact, document, lines, template, sourceDocument, payments = [], receiptPayment, remainingBalanceMinor, contractDetails,
}: {
  organization: PrintOrganization; contact: PrintContact; document: PrintDocument; lines: PrintLine[];
  template: DocumentTemplate; sourceDocument?: { document_number: string; document_type: string } | null;
  payments?: PrintPayment[]; receiptPayment?: ReceiptPayment; remainingBalanceMinor?: string; contractDetails?: ContractPrintDetails;
}) {
  const palette = template.palette;
  const style = {
    "--print-primary": palette.primary, "--print-accent": palette.accent, "--print-text": palette.text,
    "--print-muted": palette.muted, "--print-surface": palette.surface, "--print-border": palette.border,
    "--print-heading-font": template.typography.headingFont, "--print-body-font": template.typography.bodyFont,
    "--print-heading-size": `${template.typography.headingSize}px`, "--print-body-size": `${template.typography.bodySize}px`,
    "--print-line-height": template.typography.lineHeight, "--print-page-bg": template.page.background,
    "--print-margin": `${template.page.margin}mm`,
  } as CSSProperties;
  const isReceipt = Boolean(receiptPayment);
  const total = BigInt(String(document.total_minor));
  const paid = payments.reduce((sum, item) => sum + BigInt(String(item.amount_minor)), 0n);
  const remaining = remainingBalanceMinor !== undefined ? BigInt(remainingBalanceMinor) : total > paid ? total - paid : 0n;
  const title = isReceipt ? "REÇU DE PAIEMENT" : template.labels.documentTitle || ({
    invoice: "FACTURE", quote: "DEVIS", proforma: "FACTURE PRO FORMA", credit_note: "AVOIR",
    purchase_order: "BON DE COMMANDE", delivery_note: "BON DE LIVRAISON", receipt: "REÇU DE PAIEMENT",
    contract: "CONTRAT", account_statement: "RELEVÉ DE COMPTE", payment_reminder: "RELANCE DE PAIEMENT",
    expense_voucher: "JUSTIFICATIF DE DÉPENSE", goods_receipt: "BON DE RÉCEPTION",
    service_report: "RAPPORT D’INTERVENTION", certificate: "ATTESTATION", letter: "COURRIER", report: "RAPPORT",
  } as Record<DocumentKind, string>)[document.document_type];
  const address = [organization.address_line1, organization.address_line2, organization.city, organization.region, organization.postal_code, organization.country_code].filter(Boolean).join(" · ");
  const showPrices = document.document_type !== "delivery_note" && document.document_type !== "goods_receipt";

  return <div className={styles.printRoot}>
    <article className={`${styles.paper} ${template.page.size === "A5" && template.page.orientation === "landscape" ? styles.a5Landscape : template.page.size === "A5" ? styles.a5 : ""} ${template.page.size === "A3" && template.page.orientation === "landscape" ? styles.a3Landscape : template.page.size === "A3" ? styles.a3 : ""} ${template.page.size === "A4" && template.page.orientation === "landscape" ? styles.landscape : ""} ${isReceipt ? styles.receipt : ""}`} data-header={template.layout.headerStyle} data-density={template.layout.density} data-table={template.layout.tableStyle} data-totals={template.layout.totalsAlignment} data-stamp={template.layout.stampPosition} data-signature={template.layout.signatureLayout} style={style}>
      <header className={styles.header}>
        <div className={styles.issuer}>
          {template.visibility.logo ? <span className={styles.mark}>P</span> : null}
          <div><strong>{organization.legal_name || organization.name}</strong>{address ? <small>{address}</small> : null}
            {organization.contact_phone ? <small>{organization.contact_phone}</small> : null}
            {organization.contact_email ? <small>{organization.contact_email}</small> : null}
          </div>
        </div>
        <div className={styles.docHeading}><span>{title}</span><h1>{isReceipt ? receiptPayment?.receipt_number || "REÇU" : document.document_number}</h1>
          <small>{isReceipt ? receiptPayment?.payment_date : `Émis le ${document.issue_date}`}</small>
          {document.due_date && !isReceipt ? <small>Échéance : {document.due_date}</small> : null}
        </div>
      </header>

      {isReceipt && receiptPayment ? <section className={styles.receiptBody}>
        <div className={styles.receiptPaid}>✓ PAIEMENT ENREGISTRÉ</div>
        <div className={styles.partyBlock}><small>REÇU DE</small><strong>{contact?.display_name ?? "Client"}</strong>{contact?.phone ? <span>{contact.phone}</span> : null}</div>
        <div className={styles.receiptDetails}>
          <p><span>Facture concernée</span><strong>{receiptPayment.invoice_number}</strong></p>
          <p><span>Date du paiement</span><strong>{receiptPayment.payment_date}</strong></p>
          <p><span>Mode de paiement</span><strong>{receiptPayment.method.replaceAll("_", " ")}</strong></p>
          <p><span>Référence</span><strong>{receiptPayment.reference || "—"}</strong></p>
        </div>
        <div className={styles.receiptAmount}><small>MONTANT REÇU</small><strong>{formatMinorAmount(BigInt(String(receiptPayment.amount_minor)), receiptPayment.currency)}</strong></div>
        {receiptPayment.balance_minor !== undefined ? <p className={styles.receiptBalance}><span>Solde restant sur la facture</span><strong>{formatMinorAmount(BigInt(receiptPayment.balance_minor), receiptPayment.currency)}</strong></p> : null}
        <p className={styles.receiptThanks}>Merci pour votre confiance.</p>
      </section> : <>
        <section className={styles.parties}>
          <div><small>{template.labels.recipientLabel || (document.document_type === "purchase_order" ? "FOURNISSEUR" : "DESTINATAIRE")}</small><strong>{contact?.display_name ?? "Contact non renseigné"}</strong>
            {contact?.address ? <span>{contact.address}</span> : null}{contact?.phone ? <span>{contact.phone}</span> : null}
            {contact?.email ? <span>{contact.email}</span> : null}{contact?.tax_identifier ? <span>Identifiant : {contact.tax_identifier}</span> : null}
          </div>
          <div><small>{template.labels.referenceLabel || "RÉFÉRENCES"}</small><strong>{document.document_number}</strong><span>Statut : {document.status}</span>
            {sourceDocument ? <span>{document.document_type === "credit_note" ? "Facture d’origine" : "Document lié"} : {sourceDocument.document_number}</span> : null}
            {document.document_type === "quote" && document.due_date ? <span>Validité jusqu’au : {document.due_date}</span> : null}
          </div>
        </section>

        {document.document_type === "contract" && contractDetails ? <section className={styles.contractContent}>
          <h2>{contractDetails.title}</h2>
          <div className={styles.contractMeta}>
            <div><small>TYPE DE CONTRAT</small><strong>{contractDetails.contractType}</strong></div>
            <div><small>STATUT</small><strong>{contractDetails.status}</strong></div>
            <div><small>DÉBUT</small><strong>{contractDetails.startDate || "À définir"}</strong></div>
            <div><small>FIN</small><strong>{contractDetails.endDate || "À définir"}</strong></div>
            {contractDetails.valueMinor !== null ? <div><small>VALEUR CONTRACTUELLE</small><strong>{formatMinorAmount(BigInt(contractDetails.valueMinor), document.currency)}</strong></div> : null}
          </div>
          <h2>Objet et cadre de l’accord</h2>
          <p>Les parties identifiées dans le présent document conviennent de formaliser leur engagement selon les dispositions particulières, les obligations et les échéances ci-dessous.</p>
          <h2>Obligations et jalons</h2>
          {contractDetails.obligations.length ? <table className={styles.lines}><thead><tr><th>Obligation</th><th>Nature</th><th>Échéance</th><th>Statut</th><th>Montant</th></tr></thead><tbody>{contractDetails.obligations.map((item) => <tr key={item.id}><td>{item.title}</td><td>{item.type}</td><td>{item.dueDate || "—"}</td><td>{item.status}</td><td>{item.amountMinor !== null && item.currency ? formatMinorAmount(BigInt(item.amountMinor), item.currency) : "—"}</td></tr>)}</tbody></table> : <p>Aucune obligation structurée n’est associée à ce contrat.</p>}
          <h2>Dispositions particulières</h2>
          <p>Les clauses et annexes propres à cet engagement sont à compléter dans les blocs personnalisés du modèle contractuel.</p>
        </section> : null}
        {document.document_type === "quote" ? <section className={styles.proposalIntro}><small>PROPOSITION COMMERCIALE</small><h2>Votre projet, notre proposition.</h2><p>Cette proposition décrit les prestations, les quantités, les prix et les conditions de réalisation. Elle devient un engagement après acceptation selon les modalités convenues.</p></section> : null}
        {document.document_type === "proforma" ? <p className={styles.notice}>DOCUMENT PRO FORMA — estimation commerciale. Ce document n’est pas une facture définitive ni une preuve de paiement.</p> : null}
        {document.document_type === "credit_note" ? <p className={styles.notice}>AVOIR — correction commerciale liée à la facture d’origine indiquée ci-dessus.</p> : null}
        {document.document_type === "purchase_order" ? <p className={styles.notice}>COMMANDE FOURNISSEUR — merci de confirmer les quantités et la date de livraison avant exécution.</p> : null}
        {document.document_type === "delivery_note" ? <p className={styles.notice}>BON DE LIVRAISON — les quantités reçues sont à contrôler et à confirmer par le destinataire.</p> : null}

        {document.document_type !== "contract" ?         <table className={styles.lines}>
          <thead><tr><th>Désignation</th><th>Quantité</th>{showPrices ? <><th>Prix unitaire</th><th>Total</th></> : <th>Reçu / livré</th>}</tr></thead>
          <tbody>{lines.map((line) => <tr key={line.id}><td>{line.description}</td><td>{line.quantity}</td>{showPrices ? <><td>{formatMinorAmount(BigInt(String(line.unit_price_minor)), document.currency)}</td><td>{formatMinorAmount(BigInt(String(line.line_total_minor)), document.currency)}</td></> : <td>À confirmer</td>}</tr>)}</tbody>
        </table> : null}

        {!isReceipt && showPrices && document.document_type !== "contract" ? <section className={styles.totals}>
          <p><span>Sous-total</span><strong>{formatMinorAmount(BigInt(String(document.subtotal_minor)), document.currency)}</strong></p>
          {template.visibility.taxBreakdown ? <p><span>Taxes</span><strong>{formatMinorAmount(BigInt(String(document.tax_minor)), document.currency)}</strong></p> : null}
          <p className={styles.grandTotal}><span>{document.document_type === "credit_note" ? "Total de l’avoir" : "Total à régler"}</span><strong>{formatMinorAmount(total, document.currency)}</strong></p>
        </section> : null}

        {document.document_type === "invoice" && payments.length ? <section className={styles.paymentSummary}><strong>RÈGLEMENTS ENREGISTRÉS</strong>{payments.map((payment) => <p key={payment.id}><span>{payment.payment_date} · {payment.method.replaceAll("_", " ")}</span><strong>{formatMinorAmount(BigInt(String(payment.amount_minor)), payment.currency)}</strong></p>)}<p className={styles.balance}><span>Solde restant</span><strong>{formatMinorAmount(remaining, document.currency)}</strong></p></section> : null}
        {template.visibility.paymentInstructions && document.document_type !== "credit_note" ? <section className={styles.paymentInstructions}><strong>MODALITÉS DE PAIEMENT</strong><p>Espèces · Virement bancaire · Mobile Money · Référence : {document.document_number}</p></section> : null}
        {!isReceipt && document.notes ? <section className={styles.notes}><strong>NOTES ET CONDITIONS</strong><p>{document.notes}</p></section> : null}
        {document.document_type === "quote" ? <section className={styles.acceptance}><strong>ACCEPTATION DE LA PROPOSITION</strong><p>Je confirme accepter le périmètre, les prix et les conditions décrits dans ce devis.</p></section> : null}
        {document.document_type === "delivery_note" ? <section className={styles.acceptance}><strong>CONFIRMATION DE RÉCEPTION</strong><p>Réserves éventuelles : ____________________________________________________</p></section> : null}
        {template.visibility.signature ? <section className={styles.signatureGrid}><div><span>Pour {organization.name}</span><small>Nom, qualité et signature</small></div><div><span>Pour {contact?.display_name ?? "Le destinataire"}</span><small>Nom, qualité et signature</small></div></section> : null}
      </>}

      {template.blocks.filter((block) => block.enabled && block.content.trim()).sort((a, b) => a.order - b.order).map((block) => <section className={styles.customBlock} key={block.id}><strong>{block.title}</strong>{block.kind === "divider" ? <hr/> : block.kind === "table" ? <table><tbody>{parseTableBlock(block.content).map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => rowIndex === 0 ? <th key={cellIndex}>{cell}</th> : <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table> : <p>{block.content}</p>}</section>)}
      {template.visibility.stamp ? <div className={`${styles.stamp} ${template.layout.stampPosition === "top-right" ? styles.stampTopRight : template.layout.stampPosition === "bottom-left" ? styles.stampBottomLeft : styles.stampBottomRight}`}>VISA / CACHET</div> : null}
      {template.visibility.footer ? <footer className={styles.footer}><span>{template.labels.footerText || `${organization.name} · Document généré par PACTORA`}</span>{template.visibility.pageNumbers ? <span>Document {document.document_number}</span> : null}</footer> : null}
      {template.visibility.watermark ? <div className={styles.watermark}>COPIE</div> : null}
    </article>
  </div>;
}
