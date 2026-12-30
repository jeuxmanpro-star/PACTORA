import { describe, expect, it } from "vitest";
import { documentPresentationThemes, getDocumentStatusLabel, getDocumentTypeLabel } from "./document-presentation";

describe("document presentation", () => {
  it("offers distinct reusable presentation themes", () => {
    expect(documentPresentationThemes.map((theme) => theme.value)).toEqual(["classic", "editorial", "minimal", "ledger"]);
    expect(new Set(documentPresentationThemes.map((theme) => theme.value)).size).toBe(4);
  });

  it("labels commercial document types in French with a safe fallback", () => {
    expect(getDocumentTypeLabel("invoice")).toBe("Facture");
    expect(getDocumentTypeLabel("credit_note")).toBe("Avoir");
    expect(getDocumentTypeLabel("delivery_note")).toBe("Bon de livraison");
    expect(getDocumentTypeLabel("unknown")).toBe("Document commercial");
  });

  it("translates workflow states without leaking internal enum values", () => {
    expect(getDocumentStatusLabel("partially_paid")).toBe("Partiellement payé");
    expect(getDocumentStatusLabel("void")).toBe("Annulé");
    expect(getDocumentStatusLabel("unexpected")).toBe("Statut non défini");
  });
});
