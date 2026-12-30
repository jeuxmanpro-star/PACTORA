import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { generateSalesDocumentPdf } from "@/lib/sales-document-pdf";
import { getDocumentStatusLabel, getDocumentTypeLabel } from "@/lib/document-presentation";
import { getDocumentTemplate, getDocumentTemplateCategory } from "@/lib/document-template-catalog";
import { formatMinorAmount } from "@/lib/money";
import { generate } from "@pdfme/generator";
import { text, image, signature, table, barcodes } from "@pdfme/schemas";
import { buildDocumentPdfInputs } from "@/lib/document-pdf-inputs";
import { validateCustomPdfTemplate } from "@/lib/pdf-template-validation";
import type { Template } from "@pdfme/common";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function loadBrandImage(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  organizationId: string,
  category: "logo" | "stamp",
): Promise<string | null> {
  const { data: asset, error } = await supabase
    .from("organization_document_assets")
    .select("storage_path,mime_type,size_bytes")
    .eq("organization_id", organizationId)
    .eq("category", category)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !asset || !["image/png", "image/jpeg"].includes(asset.mime_type) ||
      asset.size_bytes > 2 * 1024 * 1024) return null;

  const { data, error: downloadError } = await supabase.storage
    .from("organization-brand-assets")
    .download(asset.storage_path);
  if (downloadError || !data || data.size > 2 * 1024 * 1024) return null;
  const bytes = Buffer.from(await data.arrayBuffer());
  return `data:${asset.mime_type};base64,${bytes.toString("base64")}`;
}

export async function GET(_request: Request, { params }: {
  params: Promise<{ organizationId: string; documentId: string }>;
}) {
  const { organizationId, documentId } = await params;
  if (!UUID.test(organizationId) || !UUID.test(documentId)) {
    return NextResponse.json({ error: "Document introuvable." }, { status: 404 });
  }

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: "Service indisponible." }, { status: 503 }); }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });

  const { data: document, error } = await supabase.from("sales_documents")
    .select("id,organization_id,contact_id,document_number,document_type,status,issue_date,due_date,currency,subtotal_minor,tax_minor,total_minor,notes,source_document_id,credited_invoice_id")
    .eq("id", documentId).eq("organization_id", organizationId).maybeSingle();
  if (error || !document) return NextResponse.json({ error: "Document introuvable." }, { status: 404 });

  const category = getDocumentTemplateCategory(document.document_type);
  const url = new URL(_request.url);
  if (url.searchParams.get("history") === "1") {
    const { data: generations, error: historyError } = await supabase
      .from("organization_generated_documents")
      .select("id,document_number,template_category,template_id,template_updated_at,filename,size_bytes,sha256,created_at,generated_by")
      .eq("organization_id", organizationId)
      .eq("sales_document_id", documentId)
      .order("created_at", { ascending: false })
      .limit(30);
    if (historyError) return NextResponse.json({ error: "Impossible de charger l’historique des PDF." }, { status: 500 });
    return NextResponse.json({ generations: generations ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const generationId = url.searchParams.get("generationId");
  if (generationId !== null) {
    if (!UUID.test(generationId)) return NextResponse.json({ error: "Version PDF introuvable." }, { status: 404 });
    const { data: generation, error: generationError } = await supabase
      .from("organization_generated_documents")
      .select("storage_path,filename,sha256,size_bytes")
      .eq("id", generationId)
      .eq("organization_id", organizationId)
      .eq("sales_document_id", documentId)
      .maybeSingle();
    if (generationError || !generation) return NextResponse.json({ error: "Version PDF introuvable." }, { status: 404 });
    const { data: archivedFile, error: downloadError } = await supabase.storage
      .from("organization-generated-documents").download(generation.storage_path);
    if (downloadError || !archivedFile) return NextResponse.json({ error: "Le fichier archivé est indisponible." }, { status: 404 });
    const archivedBytes = Buffer.from(await archivedFile.arrayBuffer());
    const archivedHash = createHash("sha256").update(archivedBytes).digest("hex");
    if (archivedBytes.byteLength !== Number(generation.size_bytes) || archivedHash !== generation.sha256) {
      return NextResponse.json({ error: "L’intégrité du PDF archivé n’a pas pu être vérifiée." }, { status: 409 });
    }
    return new Response(archivedBytes, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${generation.filename.replace(/[^A-Za-z0-9_.-]/g, "_")}"`,
        "Content-Length": String(archivedBytes.byteLength),
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Pactora-SHA256": archivedHash,
      },
    });
  }

  const [{ data: lines, error: linesError }, { data: organization }, { data: contact }, { data: preference }] = await Promise.all([
    supabase.from("sales_document_lines")
      .select("description,quantity,unit_price_minor,tax_rate,line_total_minor")
      .eq("sales_document_id", documentId).order("position"),
    supabase.from("organizations").select("name,legal_name,contact_email,contact_phone,address_line1,address_line2,city,region,postal_code,country_code").eq("id", organizationId).maybeSingle(),
    document.contact_id
      ? supabase.from("business_contacts").select("display_name,email,phone,address").eq("id", document.contact_id).eq("organization_id", organizationId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("organization_document_templates").select("template_id,custom_template,updated_at")
      .eq("organization_id", organizationId).eq("category", category).maybeSingle(),
  ]);
  if (linesError) return NextResponse.json({ error: "Impossible de lire les lignes du document." }, { status: 500 });

  let sourceLabel: string | null = null;
  const sourceId = document.source_document_id ?? document.credited_invoice_id;
  if (sourceId) {
    const { data: source } = await supabase.from("sales_documents")
      .select("document_number").eq("id", sourceId).eq("organization_id", organizationId).maybeSingle();
    if (source) sourceLabel = `Document lié : ${source.document_number}`;
  }

  try {
    const [organizationLogoDataUrl, organizationStampDataUrl] = await Promise.all([
      loadBrandImage(supabase, organizationId, "logo"),
      preference?.custom_template ? loadBrandImage(supabase, organizationId, "stamp") : Promise.resolve(null),
    ]);
    let bytes: Uint8Array;
    if (preference?.custom_template) {
      const validation = validateCustomPdfTemplate(preference.custom_template);
      if (!validation.valid) return NextResponse.json({ error: "Le modèle personnalisé enregistré est invalide." }, { status: 422 });
      const pdfData = {
        organizationName: organization?.name ?? "PACTORA",
        organizationLegalName: organization?.legal_name ?? null,
        organizationEmail: organization?.contact_email ?? null,
        organizationPhone: organization?.contact_phone ?? null,
        organizationAddress: organization ? [organization.address_line1, organization.address_line2, organization.postal_code, organization.city, organization.region, organization.country_code].filter(Boolean).join(", ") || null : null,
        documentType: document.document_type, documentNumber: document.document_number,
        documentLabel: getDocumentTypeLabel(document.document_type), statusLabel: getDocumentStatusLabel(document.status),
        issueDate: document.issue_date, dueDate: document.due_date, currency: document.currency,
        contactName: contact?.display_name ?? null, contactEmail: contact?.email ?? null,
        contactPhone: contact?.phone ?? null, contactAddress: contact?.address ?? null,
        lines: (lines ?? []).map(line => ({ description: line.description, quantity: String(line.quantity),
          unitPrice: formatMinorAmount(BigInt(line.unit_price_minor), document.currency), taxRate: String(line.tax_rate), total: formatMinorAmount(BigInt(line.line_total_minor), document.currency) })),
        subtotal: formatMinorAmount(BigInt(document.subtotal_minor), document.currency), tax: formatMinorAmount(BigInt(document.tax_minor), document.currency), total: formatMinorAmount(BigInt(document.total_minor), document.currency),
        notes: document.notes, sourceLabel,
        organizationLogoDataUrl,
        organizationStampDataUrl,
      };
      const template = validation.template as unknown as Template;
      bytes = await generate({ template, inputs: [buildDocumentPdfInputs(template, pdfData)],
        plugins: { text, image, signature, table, qrcode: barcodes.qrcode } });
    } else {
      bytes = await generateSalesDocumentPdf({
      organizationName: organization?.name ?? "PACTORA",
      organizationLegalName: organization?.legal_name ?? null,
      organizationEmail: organization?.contact_email ?? null,
      organizationPhone: organization?.contact_phone ?? null,
      organizationAddress: organization ? [organization.address_line1, organization.address_line2, organization.postal_code, organization.city, organization.region, organization.country_code].filter(Boolean).join(", ") || null : null,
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
      lines: (lines ?? []).map(line => ({
        description: line.description,
        quantity: String(line.quantity),
        unitPriceMinor: String(line.unit_price_minor),
        taxRate: String(line.tax_rate),
        totalMinor: String(line.line_total_minor),
      })),
      subtotalMinor: String(document.subtotal_minor),
      taxMinor: String(document.tax_minor),
      totalMinor: String(document.total_minor),
      notes: document.notes,
      sourceLabel,
      organizationLogoDataUrl,
      template: preference?.template_id ? getDocumentTemplate(category, preference.template_id) : undefined,
      });
    }
    const filename = `${document.document_number.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
    const pdfBytes = Buffer.from(bytes);
    const generationIdToStore = randomUUID();
    const storagePath = `${organizationId}/${documentId}/${generationIdToStore}.pdf`;
    const sha256 = createHash("sha256").update(pdfBytes).digest("hex");
    const { error: uploadError } = await supabase.storage
      .from("organization-generated-documents")
      .upload(storagePath, pdfBytes, { contentType: "application/pdf", upsert: false, cacheControl: "0" });
    if (uploadError) return NextResponse.json({ error: "Le PDF a été généré, mais son archivage sécurisé a échoué. Réessayez." }, { status: 503 });
    const { error: archiveError } = await supabase.from("organization_generated_documents").insert({
      id: generationIdToStore,
      organization_id: organizationId,
      sales_document_id: documentId,
      generated_by: auth.user.id,
      document_number: document.document_number,
      template_category: category,
      template_id: preference?.template_id ?? "default",
      template_updated_at: preference?.updated_at ?? null,
      storage_path: storagePath,
      filename,
      size_bytes: pdfBytes.byteLength,
      sha256,
    });
    if (archiveError) {
      await supabase.storage.from("organization-generated-documents").remove([storagePath]);
      return NextResponse.json({ error: "Le PDF a été généré, mais son entrée d’archive n’a pas pu être enregistrée." }, { status: 503 });
    }
    return new Response(pdfBytes, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Pactora-Generation-Id": generationIdToStore,
        "X-Pactora-SHA256": sha256,
      },
    });
  } catch {
    return NextResponse.json({ error: "La génération du PDF a échoué." }, { status: 500 });
  }
}
