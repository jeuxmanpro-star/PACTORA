import { NextResponse } from "next/server";
import { formatMinorAmount } from "@/lib/money";
import { exportPactPackage, type PactManifest } from "@/lib/pact-package";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const kindMap: Record<string, PactManifest["document"]["kind"]> = {
  invoice: "invoice",
  receipt: "receipt",
  quote: "quote",
  purchase_order: "purchase_order",
  delivery_note: "delivery_note",
  deposit_slip: "deposit_slip",
  voucher: "voucher",
  coupon: "coupon",
  credit_note: "custom",
};

function textElement(id: string, text: string, x: number, y: number, width: number, height: number, zIndex: number) {
  return { id, pageId: "page-1", kind: "text", x, y, width, height, rotation: 0, zIndex, text };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ organizationId: string; documentId: string }> },
) {
  const { organizationId, documentId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(documentId)) {
    return NextResponse.json({ error: "Référence de document invalide." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") {
    return NextResponse.json({ error: "Accès à cette organisation refusé." }, { status: 403 });
  }

  const { data: document, error } = await supabase.from("sales_documents")
    .select("id,organization_id,contact_id,document_number,document_type,status,issue_date,due_date,currency,subtotal_minor,tax_minor,total_minor,notes")
    .eq("id", documentId).eq("organization_id", organizationId).maybeSingle();
  if (error || !document) return NextResponse.json({ error: "Document introuvable." }, { status: 404 });

  const [{ data: lines, error: linesError }, { data: organization }, { data: contact }] = await Promise.all([
    supabase.from("sales_document_lines")
      .select("id,position,description,quantity,unit_price_minor,tax_rate,line_total_minor")
      .eq("sales_document_id", documentId).order("position"),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    document.contact_id
      ? supabase.from("business_contacts").select("display_name,email,phone,address")
          .eq("id", document.contact_id).eq("organization_id", organizationId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (linesError) return NextResponse.json({ error: "Impossible de lire les lignes du document." }, { status: 500 });

  const currency = document.currency;
  const lineRows = lines ?? [];
  const pageCount = Math.max(1, Math.ceil(lineRows.length / 12));
  const pages = Array.from({ length: pageCount }, (_, index) => ({
    id: "page-" + (index + 1),
    widthPt: 595.28,
    heightPt: 841.89,
    orientation: "portrait" as const,
  }));
  const elements = [
    textElement("organization", organization?.name ?? "PACTORA", 36, 40, 520, 34, 1),
    textElement("document-number", document.document_number, 36, 88, 520, 30, 2),
    textElement("document-status", "Statut : " + document.status, 36, 124, 520, 20, 3),
    textElement("document-date", "Émis le " + document.issue_date + (document.due_date ? " · Échéance " + document.due_date : ""), 36, 152, 520, 20, 4),
    textElement("recipient", "Destinataire : " + (contact?.display_name ?? "Non renseigné"), 36, 190, 520, 24, 5),
    ...(contact?.email ? [textElement("recipient-email", contact.email, 36, 216, 520, 18, 6)] : []),
    ...(contact?.phone ? [textElement("recipient-phone", contact.phone, 36, 238, 520, 18, 7)] : []),
    ...(contact?.address ? [textElement("recipient-address", contact.address, 36, 260, 520, 32, 8)] : []),
    ...lineRows.map((line, index) => ({
      ...textElement(
        "line-" + line.id,
        String(line.description) + " | Qté " + String(line.quantity) + " | PU " +
          formatMinorAmount(BigInt(String(line.unit_price_minor)), currency) + " | Taxe " +
          String(line.tax_rate) + "% | Total " +
          formatMinorAmount(BigInt(String(line.line_total_minor)), currency),
        36, 320 + (index % 12) * 34, 520, 28, 20 + index,
      ),
      pageId: "page-" + (Math.floor(index / 12) + 1),
    })),
    textElement("subtotal", "Sous-total : " + formatMinorAmount(BigInt(String(document.subtotal_minor)), currency), 36, 760, 520, 20, 200),
    textElement("tax", "Taxes : " + formatMinorAmount(BigInt(String(document.tax_minor)), currency), 36, 786, 520, 20, 201),
    textElement("total", "TOTAL : " + formatMinorAmount(BigInt(String(document.total_minor)), currency), 36, 812, 520, 20, 202),
  ];
  const totals = elements.splice(elements.length - 3, 3).map((element) => ({
    ...element,
    pageId: "page-" + pageCount,
  }));
  elements.push(...totals);

  const manifest: PactManifest = {
    format: "pactora.document",
    formatVersion: 1,
    createdAt: new Date().toISOString(),
    producer: { name: "PACTORA", version: "1.0.0" },
    document: {
      id: document.id,
      title: document.document_number,
      kind: kindMap[document.document_type] ?? "custom",
      locale: "fr-FR",
      currency,
      pages,
      elements,
      metadata: {
        organizationName: organization?.name ?? "PACTORA",
        documentType: document.document_type,
        issueDate: document.issue_date,
        dueDate: document.due_date,
        status: document.status,
        notes: document.notes,
        contact: contact ?? null,
      },
    },
    assets: [],
  };

  try {
    const bytes = exportPactPackage(manifest, new Map());
    const filename = (document.document_number || "document").replace(/[^a-zA-Z0-9._-]/g, "_");
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/vnd.pactora.document",
        "Content-Disposition": 'attachment; filename="' + filename + '.pact"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "La génération du fichier .pact a échoué." }, { status: 500 });
  }
}
