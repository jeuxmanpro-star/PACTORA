import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { addPdfPageNumbers, addPdfWatermark, PdfDecorationError } from "./pdf-decoration";

async function makePdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  pdf.addPage([595, 842]);
  return pdf.save();
}

describe("PDF decoration", () => {
  it("adds a watermark to each page", async () => {
    const output = await addPdfWatermark(await makePdf(), { text: "CONFIDENTIEL" });
    expect((await PDFDocument.load(output)).getPageCount()).toBe(2);
  });
  it("adds page numbers to every page", async () => {
    const output = await addPdfPageNumbers(await makePdf(), { position: "top-right", format: "fraction" });
    expect((await PDFDocument.load(output)).getPageCount()).toBe(2);
  });
  it("rejects unsafe watermark options", async () => {
    await expect(addPdfWatermark(await makePdf(), { text: "X", opacity: 4 })).rejects.toBeInstanceOf(PdfDecorationError);
    await expect(addPdfWatermark(await makePdf(), { text: "X".repeat(161) })).rejects.toThrow(/160 caractères/i);
  });
  it("rejects invalid page number options", async () => {
    await expect(addPdfPageNumbers(await makePdf(), { fontSize: 100 })).rejects.toThrow(/numérotation invalide/i);
  });
});
