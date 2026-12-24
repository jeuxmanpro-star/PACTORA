import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { applyPdfMarkups, PdfMarkupError } from "./pdf-annotations";

describe("PDF text markups", () => {
  async function createPdf() {
    const document = await PDFDocument.create();
    document.addPage([300, 400]);
    return new Uint8Array(await document.save());
  }

  it("exports a PDF with highlights, underlines and strikeouts", async () => {
    const bytes = await createPdf();
    const output = await applyPdfMarkups(bytes, [
      { pageNumber: 1, x: 30, y: 40, width: 120, height: 18, kind: "highlight", color: "yellow" },
      { pageNumber: 1, x: 30, y: 80, width: 90, height: 14, kind: "underline" },
      { pageNumber: 1, x: 30, y: 110, width: 80, height: 14, kind: "strikeout" },
    ]);
    const reopened = await PDFDocument.load(output);
    expect(reopened.getPageCount()).toBe(1);
    expect(output.byteLength).toBeGreaterThan(bytes.byteLength);
  });

  it("rejects annotations outside the document", async () => {
    await expect(applyPdfMarkups(await createPdf(), [
      { pageNumber: 2, x: 10, y: 10, width: 20, height: 10, kind: "underline" },
    ])).rejects.toBeInstanceOf(PdfMarkupError);
  });

  it("rejects invalid PDF bytes", async () => {
    await expect(applyPdfMarkups(new Uint8Array([1, 2, 3]), [
      { pageNumber: 1, x: 10, y: 10, width: 20, height: 10, kind: "highlight" },
    ])).rejects.toBeInstanceOf(PdfMarkupError);
  });
});
