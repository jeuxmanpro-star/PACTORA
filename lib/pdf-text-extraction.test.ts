import { describe, expect, it } from "vitest";
import { extractPdfText, shouldUsePdfText } from "./pdf-text-extraction";

describe("extractPdfText", () => {
  it("reconstructs spaces and line breaks from positioned PDF text fragments", () => {
    const text = extractPdfText([
      { str: "Bonjour", transform: [10, 0, 0, 10, 10, 100], width: 20 },
      { str: "le", transform: [10, 0, 0, 10, 34, 100], width: 8 },
      { str: "monde", transform: [10, 0, 0, 10, 45, 100], width: 25 },
      { str: "Deuxième ligne", transform: [10, 0, 0, 10, 10, 80], width: 75 },
    ]);
    expect(text).toBe("Bonjour le monde\nDeuxième ligne");
  });

  it("respects explicit end-of-line markers and removes empty fragments", () => {
    expect(extractPdfText([
      { str: "Facture", hasEOL: true },
      { str: "" },
      { str: "N° 2026-001" },
    ])).toBe("Facture\nN° 2026-001");
  });

  it("returns an empty string for image-only pages", () => {
    expect(extractPdfText([])).toBe("");
    expect(extractPdfText([{ str: " ", transform: [10, 0, 0, 10, 0, 0] }])).toBe("");
  });
});

describe("shouldUsePdfText", () => {
  it("does not mistake a page number or short header for a text document", () => {
    expect(shouldUsePdfText("Page 3")).toBe(false);
    expect(shouldUsePdfText("FACTURE 2026")).toBe(false);
  });

  it("accepts substantial selectable text and skips OCR for that page", () => {
    expect(shouldUsePdfText("Facture de prestation réalisée pour le client Atelier Sahel. Total toutes taxes comprises." )).toBe(true);
  });
});
