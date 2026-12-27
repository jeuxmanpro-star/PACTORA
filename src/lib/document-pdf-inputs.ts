import type { Template } from "@pdfme/common";

export interface PdfDocumentLine {
  description: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  total: string;
}

export interface PdfDocumentData {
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
  lines: PdfDocumentLine[];
  subtotal: string;
  tax: string;
  total: string;
  notes: string | null;
  sourceLabel: string | null;
  organizationLogoDataUrl?: string | null;
  organizationStampDataUrl?: string | null;
}

export function formatPdfDocumentDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
}

export function buildDocumentPdfInputs(template: Template, document: PdfDocumentData): Record<string, string> {
  const organization = document.organizationLegalName || document.organizationName;
  const lines = document.lines;
  const lineText = lines.map((line) =>
    `${line.description} · ${line.quantity} × ${line.unitPrice} · ${line.total}`,
  ).join("\n");
  const lineRows = JSON.stringify(lines.map((line) => [
    line.description, line.quantity, line.unitPrice, line.taxRate, line.total,
  ]));

  const values: Record<string, string> = {
    organization_name: organization,
    company_name: organization,
    organization_legal_name: organization,
    organization_address: document.organizationAddress || "",
    organization_email: document.organizationEmail || "",
    organization_phone: document.organizationPhone || "",
    document_label: document.documentLabel,
    document_type: document.documentType,
    document_number: document.documentNumber,
    invoice_number: document.documentNumber,
    status: document.statusLabel,
    issue_date: formatPdfDocumentDate(document.issueDate),
    date: formatPdfDocumentDate(document.issueDate),
    due_date: formatPdfDocumentDate(document.dueDate),
    contact_name: document.contactName || "",
    client_name: document.contactName || "",
    customer_name: document.contactName || "",
    supplier_name: document.contactName || "",
    contact_email: document.contactEmail || "",
    contact_phone: document.contactPhone || "",
    contact_address: document.contactAddress || "",
    subtotal: document.subtotal,
    subtotal_amount: document.subtotal,
    tax: document.tax,
    tax_amount: document.tax,
    vat_amount: document.tax,
    total: document.total,
    grand_total: document.total,
    currency: document.currency,
    currency_code: document.currency,
    document_lines: lineText,
    items: lineText,
    line_items: lineText,
    line_count: String(lines.length),
    notes: document.notes || "",
    source_label: document.sourceLabel || "",
  };
  const imageValues: Record<string, string> = {
    organization_logo: document.organizationLogoDataUrl || "",
    company_logo: document.organizationLogoDataUrl || "",
    logo: document.organizationLogoDataUrl || "",
    organization_stamp: document.organizationStampDataUrl || "",
    company_stamp: document.organizationStampDataUrl || "",
    stamp: document.organizationStampDataUrl || "",
  };

  const staticSchema = (template.basePdf && typeof template.basePdf === "object" && "staticSchema" in template.basePdf && Array.isArray((template.basePdf as { staticSchema?: unknown }).staticSchema))
    ? (template.basePdf as { staticSchema: Array<{ name?: unknown; type?: unknown; content?: unknown }> }).staticSchema
    : [];
  const allFields = [...template.schemas.flat(), ...staticSchema];
  for (const field of allFields) {
      const name = String(field.name);
      if (field.type === "table") {
        // A custom table name must not silently retain the Designer's sample rows.
        values[name] = lineRows;
      } else if (field.type === "image" && name in imageValues) {
        values[name] = imageValues[name];
      } else if (!(name in values)) {
        values[name] = typeof field.content === "string" ? field.content : "";
      }
  }

  return values;
}
