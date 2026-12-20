import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "../../../../../../../lib/supabase/server";
import { generateSalesDocumentPdf } from "../../../../../../../lib/sales-document-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
const failure = (error: string, status: number) => NextResponse.json({ error }, { status, headers: privateHeaders });

export async function GET(_request: Request, { params }: {
  params: Promise<{ organizationId: string; documentId: string }>;
}) {
  const { organizationId, documentId } = await params;
  if (!UUID.test(organizationId) || !UUID.test(documentId)) return failure("Document introuvable.", 404);

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return failure("Service indisponible.", 503);
  }

  try {
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return failure("Authentification requise.", 401);

    // Row-level security limits every read below to organizations the caller belongs to.
    const { data: document, error } = await supabase.from("sales_documents")
      .select("id, contact_id, document_number, document_type, status, source_document_id, credited_invoice_id, issue_date, due_date, currency, subtotal_minor, tax_minor, total_minor, notes")
      .eq("id", documentId).eq("organization_id", organizationId).maybeSingle();
    if (error || !document) return failure("Document introuvable.", 404);

    const sourceId = document.source_document_id ?? document.credited_invoice_id;
    const [lines, organization, contact, source] = await Promise.all([
      supabase.from("sales_document_lines").select("position, description, quantity, unit_price_minor, tax_rate, line_total_minor")
        .eq("sales_document_id", documentId).eq("organization_id", organizationId).order("position"),
      supabase.from("organizations").select("name, legal_name, contact_email, contact_phone, address_line1, address_line2, city, region, postal_code, country_code")
        .eq("id", organizationId).maybeSingle(),
      document.contact_id
        ? supabase.from("business_contacts").select("display_name, email, phone, address").eq("id", document.contact_id).eq("organization_id", organizationId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      sourceId
        ? supabase.from("sales_documents").select("document_number").eq("id", sourceId).eq("organization_id", organizationId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    // A document without its lines or issuer would be a misleading commercial record.
    if (lines.error || !lines.data || organization.error || !organization.data) return failure("Le PDF n’a pas pu être généré. Réessayez.", 503);

    const issuer = organization.data;
    const locality = [issuer.postal_code, issuer.city].filter(Boolean).join(" ");
    const bytes = await generateSalesDocumentPdf({
      documentType: document.document_type,
      status: document.status,
      documentNumber: document.document_number,
      issueDate: document.issue_date,
      dueDate: document.due_date,
      currency: document.currency,
      subtotalMinor: document.subtotal_minor,
      taxMinor: document.tax_minor,
      totalMinor: document.total_minor,
      notes: document.notes,
      sourceDocumentNumber: source.data?.document_number ?? null,
      issuer: {
        name: issuer.name,
        legalName: issuer.legal_name,
        addressLines: [issuer.address_line1, issuer.address_line2, [locality, issuer.region, issuer.country_code].filter(Boolean).join(", ")].filter((value): value is string => Boolean(value)),
        email: issuer.contact_email,
        phone: issuer.contact_phone,
      },
      customer: contact.data
        ? { name: contact.data.display_name, email: contact.data.email, phone: contact.data.phone, address: contact.data.address }
        : null,
      lines: lines.data.map(line => ({
        description: line.description,
        quantity: line.quantity,
        unitPriceMinor: line.unit_price_minor,
        taxRate: line.tax_rate,
        lineTotalMinor: line.line_total_minor,
      })),
    });

    const filename = `${String(document.document_number).replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
    return new Response(Buffer.from(bytes), {
      status: 200,
      headers: {
        ...privateHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(bytes.byteLength),
      },
    });
  } catch {
    return failure("Le PDF n’a pas pu être généré. Réessayez.", 503);
  }
}
