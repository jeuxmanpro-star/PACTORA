import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { generateSalesDocumentPdf, type SalesDocumentPdfData } from "./sales-document-pdf";

const base: SalesDocumentPdfData = {
  organizationName: "PACTORA Démonstration",
  documentNumber: "FAC-2026-00001",
  documentLabel: "Facture",
  statusLabel: "Émis",
  issueDate: "2026-12-25",
  dueDate: null,
  currency: "XOF",
  contactName: "Client de test",
  contactEmail: null,
  contactPhone: null,
  contactAddress: null,
  lines: [{
    description: "Prestation de service",
    quantity: "1",
    unitPriceMinor: "125000",
    taxRate: "0",
    totalMinor: "125000",
  }],
  subtotalMinor: "125000",
  taxMinor: "0",
  totalMinor: "125000",
  notes: null,
  sourceLabel: null,
};

describe("sales document PDF pagination", () => {
  it("creates a valid PDF for an ordinary commercial document", async () => {
    const bytes = await generateSalesDocumentPdf(base);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("embeds an organization logo without breaking the standard PDF renderer", async () => {
    const bytes = await generateSalesDocumentPdf({
      ...base,
      organizationLogoDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/5b8AAAAASUVORK5CYII=",
    });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPages()[0].node.Resources()).toBeDefined();
  });

  it("moves long notes onto additional pages instead of clipping below the footer", async () => {
    const bytes = await generateSalesDocumentPdf({
      ...base,
      notes: Array.from({ length: 140 }, (_, index) =>
        `Condition commerciale ${index + 1} : règlement et livraison selon les modalités convenues.`,
      ).join("\n"),
    });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
  });

  it("splits a single exceptionally long invoice line across pages without clipping", async () => {
    const bytes = await generateSalesDocumentPdf({
      ...base,
      lines: [{ ...base.lines[0], description: "Description détaillée ".repeat(900) }],
    });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    expect(pdf.getPageCount()).toBeLessThan(20);
  });

  it("wraps a very long unbroken reference without overflowing the text column", async () => {
    const bytes = await generateSalesDocumentPdf({
      ...base,
      notes: "REF-" + "X".repeat(5000),
    });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
  });
});
