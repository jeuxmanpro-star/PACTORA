import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { organizePdfPages, PdfOrganizeError, validatePdfPageOrder } from "@/lib/pdf-organize";

async function samplePdf(count = 3) {
  const pdf = await PDFDocument.create();
  for (let index = 0; index < count; index++) {
    const page = pdf.addPage([200 + index * 10, 300]);
    page.drawText(`PAGE-${index + 1}`);
  }
  return pdf.save();
}

describe("PDF page organizer", () => {
  it("accepts a reordered subset and rejects invalid permutations", () => {
    expect(validatePdfPageOrder([3, 1], 3)).toEqual([2, 0]);
    expect(() => validatePdfPageOrder([], 3)).toThrow(PdfOrganizeError);
    expect(() => validatePdfPageOrder([1, 1], 3)).toThrow(PdfOrganizeError);
    expect(() => validatePdfPageOrder([4], 3)).toThrow(PdfOrganizeError);
    expect(() => validatePdfPageOrder([1.5], 3)).toThrow(PdfOrganizeError);
  });

  it("reorders and removes pages without rasterizing them", async () => {
    const result = await organizePdfPages(await samplePdf(), [3, 1]);
    const output = await PDFDocument.load(result);
    expect(output.getPageCount()).toBe(2);
    expect(output.getPages().map((page) => page.getWidth())).toEqual([220, 200]);
  });

  it("rejects non-PDF data", async () => {
    await expect(organizePdfPages(new Uint8Array([1, 2, 3]), [1])).rejects.toThrow(PdfOrganizeError);
  });
});
