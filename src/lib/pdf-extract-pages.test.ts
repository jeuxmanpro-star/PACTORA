import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { extractPdfPages, parsePdfPageSelection, PdfExtractError } from "./pdf-extract-pages";

async function makePdf(count: number) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < count; i++) pdf.addPage([595, 842]);
  return pdf.save();
}

describe("PDF page extraction", () => {
  it("parses ranges, single pages and removes duplicate selections", () => {
    expect(parsePdfPageSelection("1-3, 5, 3, 7", 8)).toEqual([0, 1, 2, 4, 6]);
  });
  it("rejects invalid, reversed and out-of-range selections", () => {
    expect(() => parsePdfPageSelection("3-1", 4)).toThrow(PdfExtractError);
    expect(() => parsePdfPageSelection("1,9", 4)).toThrow(PdfExtractError);
    expect(() => parsePdfPageSelection("1;2", 4)).toThrow(PdfExtractError);
  });
  it("extracts only the requested pages in ascending order", async () => {
    const output = await extractPdfPages(await makePdf(5), "2,4-5");
    expect((await PDFDocument.load(output)).getPageCount()).toBe(3);
  });
  it("rejects malformed PDF bytes", async () => {
    await expect(extractPdfPages(new TextEncoder().encode("not a pdf"), "1")).rejects.toBeInstanceOf(PdfExtractError);
  });
});
