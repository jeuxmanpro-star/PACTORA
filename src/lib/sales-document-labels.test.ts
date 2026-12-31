import { describe, expect, it } from "vitest";
import { formatSalesDocumentDate, getSalesDocumentStatusLabel, getSalesDocumentTypeLabel } from "./sales-document-labels";

describe("commercial document labels", () => {
  it("translates every persisted sales document type for the workspace dashboard", () => {
    expect(getSalesDocumentTypeLabel("quote")).toBe("Devis");
    expect(getSalesDocumentTypeLabel("invoice")).toBe("Facture");
    expect(getSalesDocumentTypeLabel("proforma")).toBe("Facture pro forma");
    expect(getSalesDocumentTypeLabel("credit_note")).toBe("Avoir");
    expect(getSalesDocumentTypeLabel("purchase_order")).toBe("Bon de commande");
    expect(getSalesDocumentTypeLabel("delivery_note")).toBe("Bon de livraison");
  });

  it("translates every persisted sales document status without exposing database codes", () => {
    expect(getSalesDocumentStatusLabel("draft")).toBe("Brouillon");
    expect(getSalesDocumentStatusLabel("sent")).toBe("Envoyé");
    expect(getSalesDocumentStatusLabel("accepted")).toBe("Accepté");
    expect(getSalesDocumentStatusLabel("rejected")).toBe("Refusé");
    expect(getSalesDocumentStatusLabel("partially_paid")).toBe("Partiellement payé");
    expect(getSalesDocumentStatusLabel("paid")).toBe("Payé");
    expect(getSalesDocumentStatusLabel("overdue")).toBe("En retard");
    expect(getSalesDocumentStatusLabel("void")).toBe("Annulé");
  });

  it("keeps an understandable fallback for future or unknown values", () => {
    expect(getSalesDocumentStatusLabel("awaiting_review")).toBe("Awaiting review");
    expect(getSalesDocumentTypeLabel("")).toBe("Non renseigné");
  });
});

describe("commercial document date formatting", () => {
  it("formats database dates in the requested locale without timezone drift", () => {
    const french = formatSalesDocumentDate("2026-12-31", "fr-FR");
    const english = formatSalesDocumentDate("2026-12-31", "en-GB");
    expect(french).toMatch(/31/);
    expect(french).toMatch(/2026/);
    expect(french).not.toBe("2026-12-31");
    expect(english).toMatch(/31/);
    expect(english).toMatch(/2026/);
    expect(english).not.toBe("2026-12-31");
  });

  it("keeps empty, malformed and impossible dates explicit", () => {
    expect(formatSalesDocumentDate("", "fr-FR")).toBe("Date non renseignée");
    expect(formatSalesDocumentDate("31/12/2026", "fr-FR")).toBe("31/12/2026");
    expect(formatSalesDocumentDate("2026-02-30", "fr-FR")).toBe("Date invalide");
  });

  it("falls back to French when the organization locale is invalid", () => {
    expect(formatSalesDocumentDate("2026-12-31", "not_a_locale")).toMatch(/31/);
  });
});
