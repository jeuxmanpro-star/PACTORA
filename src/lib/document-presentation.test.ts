import { describe, expect, it } from "vitest";
import { documentPresentationThemes, getDocumentTypeLabel } from "./document-presentation";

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
});
