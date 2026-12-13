import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signOutAction } from "@/app/auth/actions";
import { formatMinorAmount } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AcceptQuoteForm, ConvertQuoteForm, IssueDocumentForm, RecordPaymentForm, RejectQuoteForm } from "../document-actions";
import { PrintDocumentButton } from "../print-button";

export default async function SalesDocumentDetailPage({ params }: { params: Promise<{ organizationId: string; documentId: string }> }) {
  const { organizationId, documentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: document, error } = await supabase.from("sales_documents")
    .select("id, organization_id, document_number, document_type, status, source_document_id, issue_date, due_date, currency, subtotal_minor, tax_minor, total_minor, notes")
    .eq("id", documentId).eq("organization_id", organizationId).maybeSingle();
  if (error || !document) notFound();

  const [{ data: lines }, { data: payments }, { data: organization }, { data: membership }] = await Promise.all([
    supabase.from("sales_document_lines").select("id, position, description, quantity, unit_price_minor, tax_rate, line_subtotal_minor, line_tax_minor, line_total_minor").eq("sales_document_id", documentId).order("position"),
    supabase.from("sales_payments").select("id, amount_minor, currency, payment_date, method, reference, created_at").eq("sales_document_id", documentId).order("payment_date", { ascending: false }),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role, status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  const canManageOperations = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);
  const canCreateDocuments = membership?.status === "active" && ["owner", "admin", "manager", "member"].includes(membership.role);
  const { data: sourceDocument } = document.source_document_id
    ? await supabase.from("sales_documents").select("id, document_number").eq("id", document.source_document_id).eq("organization_id", organizationId).maybeSingle()
    : { data: null };
  const paid = (payments ?? []).reduce((sum, payment) => sum + BigInt(String(payment.amount_minor)), 0n);
  const total = BigInt(String(document.total_minor));
  const remaining = total > paid ? total - paid : 0n;

  return <main className="workspace-shell">
    <header className="workspace-topbar"><Link className="auth-brand" href={`/app/${organizationId}`}><span className="wordmark-mark">P</span> PACTORA</Link><div className="workspace-header-actions"><PrintDocumentButton /><form action={signOutAction}><button className="quiet-button" type="submit">Se déconnecter</button></form></div></header>
    <section className="workspace-intro"><p className="eyebrow">{organization?.name ?? "ORGANISATION"} / DOCUMENT</p><h1>{document.document_number}</h1><p>{document.document_type.replaceAll("_", " ")} · émis le {document.issue_date}</p></section>
    <section className="workspace-section">
      <div className="document-detail-summary">
        <div><span className="eyebrow">STATUT</span><strong className={`document-status status-${document.status}`}>{document.status}</strong></div>
        <div><span className="eyebrow">TOTAL</span><strong>{formatMinorAmount(total, document.currency)}</strong></div>
        <div><span className="eyebrow">DÉJÀ REÇU</span><strong>{formatMinorAmount(paid, document.currency)}</strong></div>
        <div><span className="eyebrow">SOLDE</span><strong>{formatMinorAmount(remaining, document.currency)}</strong></div>
      </div>
      <h2 className="detail-section-title">Lignes du document</h2>
      <div className="detail-lines">{(lines ?? []).map((line) => <div className="detail-line" key={line.id}><div><strong>{line.description}</strong><span>{line.quantity} × {formatMinorAmount(BigInt(String(line.unit_price_minor)), document.currency)} · taxe {line.tax_rate}%</span></div><strong>{formatMinorAmount(BigInt(String(line.line_total_minor)), document.currency)}</strong></div>)}</div>
      <div className="document-totals"><p><span>Sous-total</span><strong>{formatMinorAmount(BigInt(String(document.subtotal_minor)), document.currency)}</strong></p><p><span>Taxes</span><strong>{formatMinorAmount(BigInt(String(document.tax_minor)), document.currency)}</strong></p><p className="grand-total"><span>Total</span><strong>{formatMinorAmount(total, document.currency)}</strong></p></div>
      {sourceDocument && <p className="document-notes">Facture créée à partir du devis <Link href={`/app/${organizationId}/documents/${sourceDocument.id}`}>{sourceDocument.document_number}</Link>.</p>}
      {document.notes && <p className="document-notes">{document.notes}</p>}
      {document.status === "draft" && canManageOperations && <div className="workspace-create"><p className="eyebrow">VALIDATION</p><h3>Prêt à émettre ?</h3><p className="auth-copy">L&apos;émission verrouille les lignes du document. Cette action ne transmet pas encore de courriel au client.</p><IssueDocumentForm organizationId={organizationId} documentId={documentId} /></div>}
    </section>
    {document.status === "draft" && !canManageOperations && <p className="team-governance-note">Votre rôle permet de préparer des documents, mais leur émission est réservée aux gestionnaires et administrateurs.</p>}
    {document.document_type === "quote" && document.status === "sent" && canManageOperations && <section className="workspace-section quote-conversion-section"><p className="eyebrow">RÉPONSE DU CLIENT</p><h2 className="detail-section-title">Enregistrer la réponse reçue</h2><p className="auth-copy">Enregistrez l&apos;acceptation ou le refus communiqué par le client. Ces actions ne constituent pas une signature électronique.</p><div className="workspace-create quote-response-actions"><AcceptQuoteForm organizationId={organizationId} documentId={documentId} /><RejectQuoteForm organizationId={organizationId} documentId={documentId} /></div></section>}
    {document.document_type === "quote" && document.status === "accepted" && canCreateDocuments && <section className="workspace-section quote-conversion-section"><p className="eyebrow">SUITE COMMERCIALE</p><h2 className="detail-section-title">Créer une facture à partir du devis</h2><p className="auth-copy">Les lignes et les montants seront repris dans une nouvelle facture brouillon. Le devis accepté restera conservé et lié à cette facture.</p><div className="workspace-create"><ConvertQuoteForm organizationId={organizationId} documentId={documentId} /></div></section>}
    {canManageOperations && document.document_type === "invoice" && ["sent", "accepted", "partially_paid", "overdue"].includes(document.status) && remaining > 0n && <section className="workspace-section payment-entry-section"><p className="eyebrow">ENCAISSEMENT</p><h2 className="detail-section-title">Enregistrer un paiement</h2><div className="workspace-create"><RecordPaymentForm organizationId={organizationId} documentId={documentId} currency={document.currency} /></div></section>}
    <section className="workspace-section payment-ledger-section"><p className="eyebrow">JOURNAL DES ENCAISSEMENTS</p><h2 className="detail-section-title">Paiements reçus</h2>{payments && payments.length ? <div className="sales-document-list">{payments.map((payment) => <article className="sales-document-card" key={payment.id}><div><h3>{formatMinorAmount(BigInt(String(payment.amount_minor)), payment.currency)}</h3><p>{payment.payment_date} · {payment.method.replaceAll("_", " ")}</p></div><span>{payment.reference ?? "Sans référence"}</span></article>)}</div> : <div className="workspace-empty"><p>Aucun paiement enregistré.</p></div>}</section>
  </main>;
}
