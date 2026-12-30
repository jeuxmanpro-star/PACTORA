import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { normalizePdfRotation, parsePdfRotationSelection, PdfRotateError, rotatePdfPages } from "@/lib/pdf-rotate";

async function samplePdf(count = 3) {
  const pdf = await PDFDocument.create();
  for (let index = 0; index < count; index++) pdf.addPage();
  return pdf.save();
}

describe("PDF rotation", () => {
  it("normalizes quarter turns and rejects invalid angles", () => {
    expect(normalizePdfRotation(450)).toBe(90);
    expect(normalizePdfRotation(-90)).toBe(270);
    expect(() => normalizePdfRotation(45)).toThrow(PdfRotateError);
  });

  it("parses and deduplicates page ranges", () => {
    expect(parsePdfRotationSelection("1-2,2,3", 3)).toEqual([0, 1, 2]);
    expect(() => parsePdfRotationSelection("3-1", 3)).toThrow(PdfRotateError);
    expect(() => parsePdfRotationSelection("1,4", 3)).toThrow(PdfRotateError);
  });

  it("rotates only selected pages and preserves existing rotation", async () => {
    const source = await samplePdf();
    const out = await rotatePdfPages(source, "2", 90);
    const doc = await PDFDocument.load(out);
    expect(doc.getPages().map((page) => page.getRotation().angle)).toEqual([0, 90, 0]);
    const secondTurn = await rotatePdfPages(out, "2", 270);
    const restored = await PDFDocument.load(secondTurn);
    expect(restored.getPages()[1].getRotation().angle).toBe(0);
  });

  it("rejects non-PDF bytes", async () => {
    await expect(rotatePdfPages(new Uint8Array([1, 2, 3]), "1", 90)).rejects.toThrow(PdfRotateError);
  });
});
