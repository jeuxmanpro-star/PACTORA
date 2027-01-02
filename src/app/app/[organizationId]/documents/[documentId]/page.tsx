import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { formatMinorAmount } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  AcceptQuoteForm,
  ConvertQuoteForm,
  CreateCreditNoteForm,
  IssueDocumentForm,
  RecordPaymentForm,
  RecordRefundForm,
  RejectQuoteForm,
} from "../document-actions";
import { DocumentPresentationStudio } from "../document-presentation-studio";
import { ReceiptPrinter } from "../receipt-printer";
import { getDocumentStatusLabel, getDocumentTypeLabel } from "@/lib/document-presentation";

export default async function SalesDocumentDetailPage({ params }: { params: Promise<{ organizationId: string; documentId: string }> }) {
  const { organizationId, documentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: document, error } = await supabase.from("sales_documents")
    .select("id, organization_id, contact_id, document_number, document_type, status, source_document_id, credited_invoice_id, issue_date, due_date, currency, subtotal_minor, tax_minor, total_minor, notes")
    .eq("id", documentId).eq("organization_id", organizationId).maybeSingle();
  if (error || !document) notFound();

  const [{ data: lines }, { data: payments, error: paymentsError }, { data: organization }, { data: membership }, { data: cashAccounts }] = await Promise.all([
    supabase.from("sales_document_lines").select("id, position, description, quantity, unit_price_minor, tax_rate, line_subtotal_minor, line_tax_minor, line_total_minor").eq("sales_document_id", documentId).order("position"),
    supabase.from("sales_payments").select("id, amount_minor, currency, payment_date, method, reference, created_at").eq("sales_document_id", documentId).eq("organization_id", organizationId).order("payment_date", { ascending: false }),
    supabase.from("organizations").select("name,legal_name,contact_email,contact_phone,address_line1,address_line2,city,region,postal_code,country_code").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role, status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("cash_accounts").select("id,name,currency,status").eq("organization_id", organizationId).eq("currency", document.currency).eq("status", "active").order("name"),
  ]);
  const { data: contact } = document.contact_id
    ? await supabase.from("business_contacts").select("display_name, email, phone, address").eq("id", document.contact_id).eq("organization_id", organizationId).maybeSingle()
    : { data: null };
  const canManageOperations = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);
  const paymentAccounts = (cashAccounts ?? []).map(account => ({ id: account.id, name: account.name }));
  const canCreateDocuments = membership?.status === "active" && ["owner", "admin", "manager", "member"].includes(membership.role);

  const sourceId = document.source_document_id ?? document.credited_invoice_id;
  const { data: sourceDocument } = sourceId
    ? await supabase.from("sales_documents").select("id, document_number, document_type").eq("id", sourceId).eq("organization_id", organizationId).maybeSingle()
    : { data: null };

  const { data: paymentReceipts } = await supabase.from("payment_receipts")
    .select("id,sales_payment_id,receipt_number")
    .eq("organization_id", organizationId)
    .eq("sales_document_id", documentId);

  const [{ data: creditNotes, error: creditNotesError }, { data: refunds, error: refundsError }] = document.document_type === "invoice"
    ? await Promise.all([
        supabase.from("sales_documents").select("id, document_number, status, total_minor, currency").eq("credited_invoice_id", documentId).eq("organization_id", organizationId).neq("status", "void").order("created_at", { ascending: false }),
        canManageOperations
          ? supabase.from("sales_refunds").select("id, amount_minor, currency, refund_date, method, reference, credit_note_id, notes, created_at").eq("sales_document_id", documentId).order("refund_date", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];

  const financialDataReady = canManageOperations && !paymentsError && !creditNotesError && !refundsError;
  const paid = (payments ?? []).reduce((sum, payment) => sum + BigInt(String(payment.amount_minor)), 0n);
  const refunded = (refunds ?? []).reduce((sum, refund) => sum + BigInt(String(refund.amount_minor)), 0n);
  const total = BigInt(String(document.total_minor));
  const issuedCreditTotal = (creditNotes ?? [])
    .filter((credit) => credit.status === "sent")
    .reduce((sum, credit) => sum + BigInt(String(credit.total_minor)), 0n);
  const reservedCreditTotal = (creditNotes ?? [])
    .reduce((sum, credit) => sum + BigInt(String(credit.total_minor)), 0n);
  const netCashReceived = paid - refunded;
  const netReceivable = total > issuedCreditTotal + netCashReceived
    ? total - issuedCreditTotal - netCashReceived
    : 0n;
  const cashRefundable = paid > refunded ? paid - refunded : 0n;
  const displayBalance = document.document_type === "invoice" ? netReceivable : (total > paid ? total - paid : 0n);

  const refundOptions = (creditNotes ?? [])
    .filter((credit) => credit.status === "sent")
    .map((credit) => {
      const allocated = (refunds ?? [])
        .filter((refund) => refund.credit_note_id === credit.id)
        .reduce((sum, refund) => sum + BigInt(String(refund.amount_minor)), 0n);
      const creditTotal = BigInt(String(credit.total_minor));
      return {
        id: credit.id,
        document_number: credit.document_number,
        remaining_minor: (creditTotal > allocated ? creditTotal - allocated : 0n).toString(),
      };
    });

  return <WorkspaceShell organizationId={organizationId} organizationName={organization?.name ?? "Organisation"} active="files" canManageTeam={membership?.status === "active" && ["owner", "admin"].includes(membership.role)} canManageFinance={canManageOperations}><main className="workspace-content document-detail-page">
    <nav className="document-detail-breadcrumb" aria-label="Fil d’Ariane"><Link href={`/app/${organizationId}/files`}>← Documents &amp; fichiers</Link><span aria-hidden="true">/</span><span>{document.document_number}</span></nav>
    <section className="workspace-intro"><p className="eyebrow">{organization?.name ?? "ORGANISATION"} / DOCUMENT</p><h1>{document.document_number}</h1><p>{document.document_type.replaceAll("_", " ")} · date {document.issue_date}</p></section>
    <section className="workspace-section document-studio-section">
      {!financialDataReady && <p className="auth-error" role="alert">{canManageOperations ? "Les données financières n’ont pas pu être vérifiées. Les soldes et les opérations de paiement sont temporairement masqués." : "Le solde net et les ajustements financiers sont réservés aux gestionnaires de l’organisation."}</p>}
      <div className="document-detail-summary">
        <div><span className="eyebrow">STATUT</span><strong className={`document-status status-${document.status}`}>{document.status}</strong></div>
        <div><span className="eyebrow">TOTAL</span><strong>{formatMinorAmount(total, document.currency)}</strong></div>
        <div><span className="eyebrow">{document.document_type === "invoice" ? "ENCAISSÉ NET" : "DÉJÀ REÇU"}</span><strong>{financialDataReady ? formatMinorAmount(document.document_type === "invoice" ? netCashReceived : paid, document.currency) : "—"}</strong></div>
        <div><span className="eyebrow">{document.document_type === "invoice" ? "RESTE À RECEVOIR" : "SOLDE"}</span><strong>{financialDataReady ? formatMinorAmount(displayBalance, document.currency) : "—"}</strong></div>
      </div>
      {document.document_type === "invoice" && financialDataReady && <div className="document-detail-summary finance-adjustment-summary">
        <div><span className="eyebrow">AVOIRS ÉMIS</span><strong>{formatMinorAmount(issuedCreditTotal, document.currency)}</strong></div>
        <div><span className="eyebrow">AVOIRS RÉSERVÉS</span><strong>{formatMinorAmount(reservedCreditTotal, document.currency)}</strong></div>
        <div><span className="eyebrow">REMBOURSÉ</span><strong>{formatMinorAmount(refunded, document.currency)}</strong></div>
        <div><span className="eyebrow">REMBOURSABLE</span><strong>{formatMinorAmount(cashRefundable, document.currency)}</strong></div>
      </div>}
      <div className="document-export-actions"><Link className="quiet-button" href={`/api/organizations/${organizationId}/documents/${documentId}/pdf`} prefetch={false}>Télécharger le PDF ↓</Link><Link className="quiet-button" href={`/app/${organizationId}/documents/${documentId}/pact`} prefetch={false}>Exporter au format .pact ↓</Link></div>
      <DocumentPresentationStudio organizationId={organizationId} document={{
        organizationName: organization?.name ?? "PACTORA",
        organizationLegalName: organization?.legal_name ?? null,
        organizationEmail: organization?.contact_email ?? null,
        organizationPhone: organization?.contact_phone ?? null,
        organizationAddress: [organization?.address_line1, organization?.address_line2, organization?.city, organization?.region, organization?.postal_code, organization?.country_code].filter(Boolean).join(", ") || null,
        documentType: document.document_type,
        documentNumber: document.document_number,
        documentLabel: getDocumentTypeLabel(document.document_type),
        statusLabel: getDocumentStatusLabel(document.status),
        issueDate: document.issue_date,
        dueDate: document.due_date,
        currency: document.currency,
        contactName: contact?.display_name ?? null,
        contactEmail: contact?.email ?? null,
        contactPhone: contact?.phone ?? null,
        contactAddress: contact?.address ?? null,
        lines: (lines ?? []).map((line) => ({
          id: line.id,
          description: line.description,
          quantity: String(line.quantity),
          unitPrice: formatMinorAmount(BigInt(String(line.unit_price_minor)), document.currency),
          taxRate: `${line.tax_rate}%`,
          total: formatMinorAmount(BigInt(String(line.line_total_minor)), document.currency),
        })),
        subtotal: formatMinorAmount(BigInt(String(document.subtotal_minor)), document.currency),
        tax: formatMinorAmount(BigInt(String(document.tax_minor)), document.currency),
        total: formatMinorAmount(total, document.currency),
        notes: document.notes,
        sourceLabel: sourceDocument
          ? `${document.document_type === "credit_note" ? "Avoir rattaché à la facture" : "Document issu de"} ${sourceDocument.document_number}`
          : null,
      }} />
      <section className="workspace-section receipt-preview-section" aria-label="Aperçu du reçu thermique">
        <p className="eyebrow">IMPRESSION THERMIQUE</p>
        <h2 className="detail-section-title">Aperçu du reçu</h2>
        <ReceiptPrinter
          title={organization?.legal_name || organization?.name || "PACTORA"}
          subtitle={getDocumentTypeLabel(document.document_type)}
          documentNumber={document.document_number}
          issueDate={document.issue_date}
          recipientName={contact?.display_name ?? null}
          recipientDetails={[contact?.email, contact?.phone, contact?.address].filter(Boolean).join(" · ") || null}
          dueDate={document.due_date}
          items={(lines ?? []).map((line) => ({
            label: line.description,
            quantity: String(line.quantity),
            amount: formatMinorAmount(BigInt(String(line.line_total_minor)), document.currency),
          }))}
          subtotal={formatMinorAmount(BigInt(String(document.subtotal_minor)), document.currency)}
          tax={formatMinorAmount(BigInt(String(document.tax_minor)), document.currency)}
          total={formatMinorAmount(total, document.currency)}
          footer={organization?.contact_email || "Merci pour votre confiance."}
        />
      </section>
      {document.status === "draft" && canManageOperations && <div className="workspace-create"><p className="eyebrow">VALIDATION</p><h3>{document.document_type === "credit_note" ? "Émettre cet avoir ?" : "Prêt à émettre ?"}</h3><p className="auth-copy">L&apos;émission verrouille les lignes du document. Cette action ne transmet pas encore de courriel au client.</p><IssueDocumentForm organizationId={organizationId} documentId={documentId} /></div>}
    </section>
    {document.status === "draft" && !canManageOperations && <p className="team-governance-note">Votre rôle permet de préparer des documents, mais leur émission est réservée aux gestionnaires et administrateurs.</p>}
    {document.document_type === "quote" && document.status === "sent" && canManageOperations && <section className="workspace-section quote-conversion-section"><p className="eyebrow">RÉPONSE DU CLIENT</p><h2 className="detail-section-title">Enregistrer la réponse reçue</h2><p className="auth-copy">Enregistrez l&apos;acceptation ou le refus communiqué par le client. Ces actions ne constituent pas une signature électronique.</p><div className="workspace-create quote-response-actions"><AcceptQuoteForm organizationId={organizationId} documentId={documentId} /><RejectQuoteForm organizationId={organizationId} documentId={documentId} /></div></section>}
    {document.document_type === "quote" && document.status === "accepted" && canCreateDocuments && <section className="workspace-section quote-conversion-section"><p className="eyebrow">SUITE COMMERCIALE</p><h2 className="detail-section-title">Créer une facture à partir du devis</h2><p className="auth-copy">Les lignes et les montants seront repris dans une nouvelle facture brouillon. Le devis accepté restera conservé et lié à cette facture.</p><div className="workspace-create"><ConvertQuoteForm organizationId={organizationId} documentId={documentId} /></div></section>}
    {document.document_type === "invoice" && canManageOperations && ["sent", "accepted", "partially_paid", "paid", "overdue"].includes(document.status) && <section className="workspace-section credit-note-section"><p className="eyebrow">AJUSTEMENT COMMERCIAL</p><h2 className="detail-section-title">Avoirs associés</h2><p className="auth-copy">Un avoir émis réduit le montant commercial à recevoir. Un avoir brouillon réserve déjà une partie du plafond disponible.</p>{creditNotesError ? <p className="auth-error" role="alert">Les avoirs associés ne peuvent pas être vérifiés pour le moment.</p> : creditNotes && creditNotes.length > 0 ? <div className="sales-document-list">{creditNotes.map((credit) => <article className="sales-document-card" key={credit.id}><div><h3><Link href={`/app/${organizationId}/documents/${credit.id}`}>{credit.document_number}</Link></h3><p>{credit.status} · {formatMinorAmount(BigInt(String(credit.total_minor)), credit.currency)}</p></div><span>{credit.status === "sent" ? "Émis" : "Réservé"}</span></article>)}</div> : <div className="workspace-empty"><p>Aucun avoir associé à cette facture.</p></div>}<div className="workspace-create"><h3>Créer un avoir</h3><CreateCreditNoteForm organizationId={organizationId} invoiceId={documentId} /></div></section>}
    {document.document_type === "invoice" && financialDataReady && canManageOperations && ["sent", "accepted", "partially_paid", "paid", "overdue"].includes(document.status) && displayBalance > 0n && <section className="workspace-section payment-entry-section"><p className="eyebrow">ENCAISSEMENT</p><h2 className="detail-section-title">Enregistrer un paiement</h2><div className="workspace-create"><RecordPaymentForm organizationId={organizationId} documentId={documentId} currency={document.currency} accounts={paymentAccounts} /></div></section>}
    {document.document_type === "invoice" && financialDataReady && canManageOperations && cashRefundable > 0n && <section className="workspace-section refund-entry-section"><p className="eyebrow">SORTIE DE TRÉSORERIE</p><h2 className="detail-section-title">Enregistrer un remboursement</h2><div className="workspace-create"><RecordRefundForm organizationId={organizationId} invoiceId={documentId} currency={document.currency} availableMinor={cashRefundable.toString()} creditNotes={refundOptions} accounts={paymentAccounts} /></div></section>}
    <section className="workspace-section payment-ledger-section"><p className="eyebrow">JOURNAL DES ENCAISSEMENTS</p><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="detail-section-title">Paiements reçus</h2><Link className="quiet-button" href={`/app/${organizationId}/receipts`}>Registre des reçus ↗</Link></div>{paymentsError ? <p className="auth-error" role="alert">Le journal des paiements est indisponible. Aucun historique partiel n’est affiché.</p> : payments && payments.length ? <div className="sales-document-list">{payments.map((payment) => {
      const receipt = (paymentReceipts ?? []).find((item) => item.sales_payment_id === payment.id);
      return <article className="sales-document-card" key={payment.id}>
        <div><h3>{formatMinorAmount(BigInt(String(payment.amount_minor)), payment.currency)}</h3><p>{payment.payment_date} · {payment.method.replaceAll("_", " ")}</p></div>
        <div className="payment-receipt-actions"><span>{payment.reference ?? "Sans référence"}</span>{receipt && <Link href={`/app/${organizationId}/receipts/${receipt.id}`}>Voir le reçu {receipt.receipt_number} ↗</Link>}</div>
      </article>;
    })}</div> : <div className="workspace-empty"><p>Aucun paiement enregistré.</p></div>}</section>
    {document.document_type === "invoice" && canManageOperations && <section className="workspace-section refund-ledger-section"><p className="eyebrow">JOURNAL DES REMBOURSEMENTS</p><h2 className="detail-section-title">Remboursements enregistrés</h2>{refundsError ? <p className="auth-error" role="alert">Le journal des remboursements est indisponible. Aucun historique partiel n’est affiché.</p> : refunds && refunds.length ? <div className="sales-document-list">{refunds.map((refund) => <article className="sales-document-card" key={refund.id}><div><h3>{formatMinorAmount(BigInt(String(refund.amount_minor)), refund.currency)}</h3><p>{refund.refund_date} · {refund.method.replaceAll("_", " ")}</p>{refund.credit_note_id && <p>Avoir associé : {(creditNotes ?? []).find((credit) => credit.id === refund.credit_note_id)?.document_number ?? "Avoir"}</p>}</div><span>{refund.reference ?? "Sans référence"}</span></article>)}</div> : <div className="workspace-empty"><p>Aucun remboursement enregistré.</p></div>}</section>}
  </main></WorkspaceShell>;
}
