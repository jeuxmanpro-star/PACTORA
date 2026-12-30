import { describe, expect, it } from "vitest";
import { buildPdfLayoutBlocks, buildPdfLayoutLines, buildPlainTextLayoutLines } from "./pdf-layout";

describe("PDF layout reconstruction", () => {
  it("groups positioned fragments and estimates font styling and alignment", () => {
    const lines = buildPdfLayoutLines([
      { str: "Titre", transform: [18, 0, 0, 18, 240, 700], width: 45, fontName: "Arial-Bold" },
      { str: "de page", transform: [18, 0, 0, 18, 288, 700], width: 62, fontName: "Arial-Bold" },
      { str: "Texte", transform: [10, 0, 0, 10, 36, 670], width: 24, fontName: "Arial" },
    ], 595);
    expect(lines).toHaveLength(2);
    expect(lines[0].text).toBe("Titre de page");
    expect(lines[0].bold).toBe(true);
    expect(lines[0].alignment).toBe("center");
  });

  it("recognizes repeated column anchors as a table", () => {
    const lines = buildPdfLayoutLines([
      { str: "Article", transform: [10, 0, 0, 10, 36, 700], width: 40 },
      { str: "Montant", transform: [10, 0, 0, 10, 250, 700], width: 50 },
      { str: "Papier", transform: [10, 0, 0, 10, 36, 680], width: 35 },
      { str: "5000", transform: [10, 0, 0, 10, 250, 680], width: 24 },
    ], 595);
    expect(buildPdfLayoutBlocks(lines)[0]).toMatchObject({ kind: "table", rows: expect.any(Array) });
  });

  it("keeps OCR fallback text editable and detects uppercase headings", () => {
    const lines = buildPlainTextLayoutLines("FACTURE\nPrestation réalisée pour le client.");
    const blocks = buildPdfLayoutBlocks(lines);
    expect(blocks[0].kind).toBe("heading");
    expect(blocks[1].kind).toBe("paragraph");
  });
});
