import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { PrintDocumentButton } from "@/app/app/[organizationId]/documents/print-button";
import { DocumentPrintView } from "@/app/app/[organizationId]/documents/document-print-view";
import { documentTemplateSchema, getDefaultDocumentTemplate } from "@/lib/document-design";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function PaymentReceiptPage({ params }: { params: Promise<{ organizationId: string; paymentId: string }> }) {
  const { organizationId, paymentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: payment, error: paymentError } = await supabase.from("sales_payments")
    .select("id,organization_id,sales_document_id,amount_minor,currency,payment_date,method,reference,receipt_template_snapshot,receipt_template_id,receipt_template_revision")
    .eq("id", paymentId).eq("organization_id", organizationId).maybeSingle();
  if (paymentError || !payment) notFound();

  const [{ data: document }, { data: organization }, { data: membership }, { data: receiptTemplateRow }] = await Promise.all([
    supabase.from("sales_documents")
      .select("id,organization_id,contact_id,document_number,document_type,status,issue_date,due_date,currency,subtotal_minor,tax_minor,total_minor,notes")
      .eq("id", payment.sales_document_id).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("organizations")
      .select("name,legal_name,contact_email,contact_phone,address_line1,address_line2,city,region,postal_code,country_code,currency_code")
      .eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    payment.receipt_template_snapshot ? Promise.resolve({ data: null }) : supabase.from("organization_document_templates")
      .select("id,config,is_default").eq("organization_id", organizationId).eq("document_type", "receipt")
      .eq("is_default", true).is("archived_at", null).maybeSingle(),
  ]);
  if (!document || !organization || membership?.status !== "active") notFound();

  const { data: contact } = document.contact_id
    ? await supabase.from("business_contacts").select("display_name,email,phone,tax_identifier,address")
      .eq("id", document.contact_id).eq("organization_id", organizationId).maybeSingle()
    : { data: null };

  const snapshotTemplate = payment.receipt_template_snapshot
    ? documentTemplateSchema.safeParse({ ...payment.receipt_template_snapshot, id: payment.receipt_template_id ?? undefined, isDefault: false })
    : null;
  const activeTemplate = snapshotTemplate?.success
    ? snapshotTemplate.data
    : receiptTemplateRow
      ? documentTemplateSchema.safeParse({ ...receiptTemplateRow.config, id: receiptTemplateRow.id, isDefault: receiptTemplateRow.is_default }).data ?? getDefaultDocumentTemplate("receipt")
      : getDefaultDocumentTemplate("receipt");

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="billing" canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={["owner", "admin", "manager"].includes(membership.role)}>
    <main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">FACTURATION / PREUVE DE PAIEMENT</p>
        <h1>Reçu de paiement.</h1>
        <p>Reçu lié à la facture {document.document_number}. Le reçu confirme uniquement le paiement enregistré.</p>
        <div className="workspace-header-actions"><PrintDocumentButton/><Link className="quiet-button" href={`/app/${organizationId}/documents/${document.id}`}>Retour à la facture ↗</Link></div>
      </section>
      <DocumentPrintView
        organization={organization}
        contact={contact ?? null}
        document={{ ...document, document_type: document.document_type as "invoice" | "quote" | "proforma" | "credit_note" | "purchase_order" | "delivery_note" }}
        lines={[]}
        template={activeTemplate}
        receiptPayment={{ ...payment, invoice_number: document.document_number }}
      />
    </main>
  </WorkspaceShell>;
}
