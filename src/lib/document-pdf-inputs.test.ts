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

  it("formats dates consistently in French and handles missing due dates", () => {
    expect(formatPdfDocumentDate("2026-12-26")).toBe("26 décembre 2026");
    expect(formatPdfDocumentDate(null)).toBe("—");
  });
});
