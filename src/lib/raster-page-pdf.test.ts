import { describe, expect, it } from "vitest";
import { buildSinglePagePdf } from "./raster-page-pdf";

describe("buildSinglePagePdf", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

  it("creates a one-page PDF with a valid cross-reference offset", () => {
    const pdf = buildSinglePagePdf(jpeg, 1200, 1600);
    const text = new TextDecoder().decode(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Type /Pages /Kids [3 0 R] /Count 1");
    expect(text).toContain("/Filter /DCTDecode");
    const xrefOffset = Number(text.match(/startxref\n(\d+)/)?.[1]);
    expect(text.slice(xrefOffset, xrefOffset + 4)).toBe("xref");
    expect(text.endsWith("%%EOF\n")).toBe(true);
  });

  it("rejects invalid dimensions and non-JPEG input", () => {
    expect(() => buildSinglePagePdf(jpeg, 0, 1)).toThrow();
    expect(() => buildSinglePagePdf(new Uint8Array([1, 2, 3]), 1, 1)).toThrow();
  });
});
