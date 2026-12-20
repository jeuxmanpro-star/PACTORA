import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { mergePdfDocuments, PdfMergeError } from "./pdf-merge";

async function makePdf(pageCount: number) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) pdf.addPage([595, 842]);
  return pdf.save();
}

describe("PDF merge", () => {
  it("merges pages in the input order", async () => {
    const merged = await mergePdfDocuments([await makePdf(2), await makePdf(1)]);
    const result = await PDFDocument.load(merged);
    expect(result.getPageCount()).toBe(3);
  });
  it("requires at least two PDFs", async () => {
    await expect(mergePdfDocuments([await makePdf(1)])).rejects.toBeInstanceOf(PdfMergeError);
  });
  it("rejects files without a PDF signature", async () => {
    await expect(mergePdfDocuments([new TextEncoder().encode("not pdf"), await makePdf(1)])).rejects.toThrow(/pas un PDF valide/i);
  });
  it("rejects a document set above the page limit", async () => {
    const large = await makePdf(501);
    await expect(mergePdfDocuments([large, await makePdf(1)])).rejects.toThrow(/500 pages/i);
  });
});
