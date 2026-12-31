import { describe, expect, it } from "vitest";
import { getSalesDocumentStatusLabel, getSalesDocumentTypeLabel } from "./sales-document-labels";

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
