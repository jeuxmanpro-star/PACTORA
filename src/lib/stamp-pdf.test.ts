import { createHash } from "node:crypto";
import { degrees, PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { applyStampToPdf, StampPdfError } from "./stamp-pdf";

const png = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
));
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function sourcePdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 800]);
  return pdf.save();
}

describe("Pactora PDF stamp rendering", () => {
  it("adds a verified PNG to a new PDF output", async () => {
    const source = await sourcePdf();
    const result = await applyStampToPdf({
      sourcePdf: source, expectedSourceSha256: digest(source), stampPng: png,
      pageNumber: 1, x: 0.7, y: 0.75, width: 0.2, height: 0.15,
      generatedAt: new Date("2026-12-15T10:00:00.000Z"),
    });
    expect(result.sourceSha256).toBe(digest(source));
    expect(result.finalPdfSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.finalPdfSha256).not.toBe(result.sourceSha256);
    const rendered = await PDFDocument.load(result.pdfBytes);
    expect(rendered.getPageCount()).toBe(1);
    expect(rendered.getSubject()).toContain("Pactora Stamp Studio");
    expect(rendered.getProducer()).toBeTruthy();
  });

  it("refuses a source version whose checksum no longer matches", async () => {
    const source = await sourcePdf();
    await expect(applyStampToPdf({
      sourcePdf: new Uint8Array([...source, 0]), expectedSourceSha256: digest(source), stampPng: png,
      pageNumber: 1, x: 0.7, y: 0.75, width: 0.2, height: 0.15,
    })).rejects.toMatchObject({ code: "source_checksum_mismatch" });
  });

  it("refuses coordinates outside the page", async () => {
    const source = await sourcePdf();
    await expect(applyStampToPdf({
      sourcePdf: source, expectedSourceSha256: digest(source), stampPng: png,
      pageNumber: 1, x: 0.9, y: 0.9, width: 0.2, height: 0.2,
    })).rejects.toBeInstanceOf(StampPdfError);
  });

  it("refuses an unavailable page", async () => {
    const source = await sourcePdf();
    await expect(applyStampToPdf({
      sourcePdf: source, expectedSourceSha256: digest(source), stampPng: png,
      pageNumber: 2, x: 0.7, y: 0.75, width: 0.2, height: 0.15,
    })).rejects.toMatchObject({ code: "page_not_found" });
  });

  it("maps normalized coordinates on a page rotated by 90 degrees", async () => {
    const sourceDoc = await PDFDocument.create();
    const rotatedPage = sourceDoc.addPage([600, 800]);
    rotatedPage.setRotation(degrees(90));
    const source = await sourceDoc.save();
    const result = await applyStampToPdf({
      sourcePdf: source, expectedSourceSha256: digest(source), stampPng: png,
      pageNumber: 1, x: 0.7, y: 0.72, width: 0.18, height: 0.12,
    });
    const rendered = await PDFDocument.load(result.pdfBytes);
    expect(rendered.getPage(0).getRotation().angle).toBe(90);
  });

  it("rejects non-PNG stamp bytes", async () => {
    const source = await sourcePdf();
    await expect(applyStampToPdf({
      sourcePdf: source, expectedSourceSha256: digest(source), stampPng: new Uint8Array([1, 2, 3]),
      pageNumber: 1, x: 0.7, y: 0.75, width: 0.2, height: 0.15,
    })).rejects.toMatchObject({ code: "invalid_stamp" });
  });

});
