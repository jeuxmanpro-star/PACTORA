import { describe, expect, it } from "vitest";
import type { Template } from "@pdfme/common";
import { buildDocumentPdfInputs, formatPdfDocumentDate, type PdfDocumentData } from "./document-pdf-inputs";

const document: PdfDocumentData = {
  organizationName: "PACTORA",
  organizationLegalName: "PACTORA SARL",
  organizationEmail: "contact@pactora.example",
  organizationPhone: "+226 70 00 00 00",
  organizationAddress: "Ouagadougou, Burkina Faso",
  documentType: "invoice",
  documentNumber: "FAC-2026-001",
  documentLabel: "FACTURE",
  statusLabel: "Envoyée",
  issueDate: "2026-12-26",
  dueDate: null,
  currency: "XOF",
  contactName: "Client Exemple",
  contactEmail: "client@example.com",
  contactPhone: null,
  contactAddress: null,
  lines: [
    { description: "Prestation A", quantity: "2", unitPrice: "5 000", taxRate: "18 %", total: "10 000" },
    { description: "Prestation B", quantity: "1", unitPrice: "2 500", taxRate: "0 %", total: "2 500" },
  ],
  subtotal: "12 500",
  tax: "1 800",
  total: "14 300",
  notes: "Paiement à réception.",
  sourceLabel: "Commande CMD-001",
};

describe("document PDF field binding", () => {
  it("maps standard business fields and common aliases", () => {
    const template = {
      basePdf: { width: 210, height: 297, padding: [10, 10, 10, 10] },
      schemas: [[
        { name: "invoice_number", type: "text", content: "" },
        { name: "client_name", type: "text", content: "" },
        { name: "grand_total", type: "text", content: "" },
      ]],
    } as unknown as Template;
    const values = buildDocumentPdfInputs(template, document);

    expect(values.organization_name).toBe("PACTORA SARL");
    expect(values.invoice_number).toBe("FAC-2026-001");
    expect(values.client_name).toBe("Client Exemple");
    expect(values.grand_total).toBe("14 300");
    expect(values.currency_code).toBe("XOF");
    expect(values.line_count).toBe("2");
  });

  it("serializes table fields as structured rows while retaining multiline text aliases", () => {
    const template = {
      basePdf: { width: 210, height: 297, padding: [10, 10, 10, 10] },
      schemas: [[
        { name: "document_lines", type: "table", content: "" },
        { name: "items", type: "text", content: "" },
        { name: "custom_note", type: "text", content: "Valeur de démonstration" },
      ]],
    } as unknown as Template;
    const values = buildDocumentPdfInputs(template, document);

    expect(JSON.parse(values.document_lines)).toEqual([
      ["Prestation A", "2", "5 000", "18 %", "10 000"],
      ["Prestation B", "1", "2 500", "0 %", "2 500"],
    ]);
    expect(values.items).toContain("Prestation A");
    expect(values.custom_note).toBe("Valeur de démonstration");
  });

  it("replaces sample rows in custom-named table schemas with the real document lines", () => {
    const template = {
      basePdf: { width: 210, height: 297, padding: [10, 10, 10, 10] },
      schemas: [[
        { name: "invoice_items_table", type: "table", content: JSON.stringify([["Sample", "1"]]) },
        { name: "custom_services_grid", type: "table", content: JSON.stringify([["Demo", "0"]]) },
      ]],
    } as unknown as Template;
    const values = buildDocumentPdfInputs(template, document);
    const expected = [
      ["Prestation A", "2", "5 000", "18 %", "10 000"],
      ["Prestation B", "1", "2 500", "0 %", "2 500"],
    ];
    expect(JSON.parse(values.invoice_items_table)).toEqual(expected);
    expect(JSON.parse(values.custom_services_grid)).toEqual(expected);
  });

  it("injects the latest organization logo and stamp into matching image fields", () => {
    const template = {
      basePdf: { width: 210, height: 297, padding: [10, 10, 10, 10] },
      schemas: [[
        { name: "organization_logo", type: "image", content: "" },
        { name: "organization_stamp", type: "image", content: "" },
        { name: "company_logo", type: "image", content: "" },
        { name: "logo", type: "text", content: "Champ texte logo" },
      ]],
    } as unknown as Template;
    const values = buildDocumentPdfInputs(template, {
      ...document,
      organizationLogoDataUrl: "data:image/png;base64,bG9nbw==",
      organizationStampDataUrl: "data:image/jpeg;base64,c3RhbXA=",
    });

    expect(values.organization_logo).toBe("data:image/png;base64,bG9nbw==");
    expect(values.company_logo).toBe("data:image/png;base64,bG9nbw==");
    expect(values.organization_stamp).toBe("data:image/jpeg;base64,c3RhbXA=");
    expect(values.logo).toBe("Champ texte logo");
  });

  it("binds organization data and image assets in repeating static header and footer fields", () => {
    const template = {
      basePdf: {
        width: 210, height: 297, padding: [10, 10, 10, 10],
        staticSchema: [
          { name: "organization_name", type: "text", content: "" },
          { name: "organization_logo", type: "image", content: "" },
          { name: "footer_reference", type: "text", content: "" },
        ],
      },
      schemas: [[{ name: "document_number", type: "text", content: "" }]],
    } as unknown as Template;
    const values = buildDocumentPdfInputs(template, {
      ...document,
      organizationLogoDataUrl: "data:image/png;base64,bG9nbw==",
    });

    expect(values.organization_name).toBe("PACTORA SARL");
    expect(values.organization_logo).toBe("data:image/png;base64,bG9nbw==");
    expect(values.footer_reference).toBe("");
    expect(values.document_number).toBe("FAC-2026-001");
  });

  it("adapts real rows to compact three-column receipt tables", () => {
    const template = {
      basePdf: { width: 80, height: 200 },
      schemas: [[{
        name: "receipt_items",
        type: "table",
        head: ["Article", "Qté", "Montant"],
        content: JSON.stringify([["Exemple", "1", "0"]]),
      }]],
    } as unknown as Template;
    const values = buildDocumentPdfInputs(template, document);
    expect(JSON.parse(values.receipt_items)).toEqual([
      ["Prestation A", "2", "10 000"],
      ["Prestation B", "1", "2 500"],
    ]);
  });

  it("maps columns from French and English labels without changing their order", () => {
    const template = {
      basePdf: { width: 210, height: 297 },
      schemas: [[{
        name: "custom_lines",
        type: "table",
        head: ["Total", "Description", "Taxe", "Prix unitaire", "Quantité"],
        content: "[]",
      }]],
    } as unknown as Template;
    const values = buildDocumentPdfInputs(template, document);
    expect(JSON.parse(values.custom_lines)[0]).toEqual([
      "10 000", "Prestation A", "18 %", "5 000", "2",
    ]);
  });

  it("uses the canonical five-column mapping when a custom table has no labels", () => {
    const template = {
      basePdf: { width: 80, height: 200 },
      schemas: [[{
        name: "coupon_lines",
        type: "table",
        content: "[]",
      }]],
    } as unknown as Template;
    const values = buildDocumentPdfInputs(template, document);
    expect(JSON.parse(values.coupon_lines)[0]).toEqual([
      "Prestation A", "2", "5 000", "18 %", "10 000",
    ]);
  });

  it("formats dates consistently in French and handles missing due dates", () => {
    expect(formatPdfDocumentDate("2026-12-26")).toBe("26 décembre 2026");
    expect(formatPdfDocumentDate(null)).toBe("—");
  });
});
