import { createHash } from "node:crypto";
import { degrees, PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { applyStampToPdf, applyStampsToPdf, mapDisplayedPlacementToPdfRect, StampPdfError } from "./stamp-pdf";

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

describe("PDF page coordinate transforms", () => {
  const placement = { x: 0.1, y: 0.2, width: 0.3, height: 0.25 };

  it.each([
    [0, { x: 60, y: 440, width: 180, height: 200 }],
    [90, { x: 120, y: 80, width: 150, height: 240 }],
    [180, { x: 360, y: 160, width: 180, height: 200 }],
    [270, { x: 330, y: 480, width: 150, height: 240 }],
  ])("maps visible top-left placement correctly at %i degrees", (rotation, expected) => {
    expect(mapDisplayedPlacementToPdfRect(600, 800, rotation, placement)).toEqual(expected);
  });

  it("normalizes equivalent rotations", () => {
    expect(mapDisplayedPlacementToPdfRect(600, 800, 450, placement))
      .toEqual(mapDisplayedPlacementToPdfRect(600, 800, 90, placement));
  });

  it("rejects invalid page geometry", () => {
    expect(() => mapDisplayedPlacementToPdfRect(600, 800, 45, placement))
      .toThrowError(StampPdfError);
    expect(() => mapDisplayedPlacementToPdfRect(600, 800, 0, { ...placement, x: 0.9 }))
      .toThrowError(StampPdfError);
  });
});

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


describe("Pactora multi-placement stamp rendering", () => {
  it("applies several stamps across different pages in one immutable output", async () => {
    const sourceDoc = await PDFDocument.create();
    sourceDoc.addPage([600, 800]);
    sourceDoc.addPage([800, 600]);
    const source = await sourceDoc.save();

    const result = await applyStampsToPdf({
      sourcePdf: source,
      expectedSourceSha256: digest(source),
      generatedAt: new Date("2026-12-17T03:00:00.000Z"),
      placements: [
        { stampPng: png, pageNumber: 1, x: 0.1, y: 0.2, width: 0.2, height: 0.15 },
        { stampPng: png, pageNumber: 1, x: 0.65, y: 0.72, width: 0.18, height: 0.12, rotation: 45 },
        { stampPng: png, pageNumber: 2, x: 0.4, y: 0.3, width: 0.25, height: 0.2, rotation: 180 },
      ],
    });

    const rendered = await PDFDocument.load(result.pdfBytes);
    expect(result.pageCount).toBe(2);
    expect(rendered.getPageCount()).toBe(2);
    expect(result.sourceSha256).toBe(digest(source));
    expect(result.finalPdfSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.finalPdfSha256).not.toBe(result.sourceSha256);
    expect(rendered.getSubject()).toContain("cachets graphiques");
  });

  it("rejects empty or oversized placement batches", async () => {
    const source = await sourcePdf();
    await expect(applyStampsToPdf({
      sourcePdf: source, expectedSourceSha256: digest(source), placements: [],
    })).rejects.toMatchObject({ code: "invalid_geometry" });
    await expect(applyStampsToPdf({
      sourcePdf: source,
      expectedSourceSha256: digest(source),
      placements: Array.from({ length: 31 }, () => ({
        stampPng: png, pageNumber: 1, x: 0.1, y: 0.1, width: 0.1, height: 0.1,
      })),
    })).rejects.toMatchObject({ code: "invalid_geometry" });
  });

  it("rejects placements targeting a missing page or invalid rotation", async () => {
    const source = await sourcePdf();
    await expect(applyStampsToPdf({
      sourcePdf: source, expectedSourceSha256: digest(source),
      placements: [{ stampPng: png, pageNumber: 2, x: 0.1, y: 0.1, width: 0.2, height: 0.2 }],
    })).rejects.toMatchObject({ code: "invalid_geometry" });
    await expect(applyStampsToPdf({
      sourcePdf: source, expectedSourceSha256: digest(source),
      placements: [{ stampPng: png, pageNumber: 1, x: 0.1, y: 0.1, width: 0.2, height: 0.2, rotation: 360 }],
    })).rejects.toMatchObject({ code: "invalid_geometry" });
  });
});
