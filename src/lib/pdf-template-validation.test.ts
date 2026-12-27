import { describe, expect, it } from "vitest";
import { validateCustomPdfTemplate } from "./pdf-template-validation";

const validTemplate = {
  basePdf: { width: 210, height: 297, padding: [10, 10, 10, 10] },
  schemas: [[{ name: "document_number", type: "text", position: { x: 10, y: 10 }, width: 80, height: 10 }]],
};

describe("validateCustomPdfTemplate", () => {
  it("accepts a valid one-page PDF template", () => {
    const result = validateCustomPdfTemplate(validTemplate);
    expect(result.valid).toBe(true);
  });

  it("rejects missing pages, non-array schemas and too many pages", () => {
    expect(validateCustomPdfTemplate({ basePdf: {} }).valid).toBe(false);
    expect(validateCustomPdfTemplate({ basePdf: {}, schemas: {} }).valid).toBe(false);
    expect(validateCustomPdfTemplate({ basePdf: {}, schemas: Array.from({ length: 101 }, () => []) }).valid).toBe(false);
  });

  it("rejects malformed pages and more than 300 fields", () => {
    expect(validateCustomPdfTemplate({ basePdf: {}, schemas: [null] }).valid).toBe(false);
    expect(validateCustomPdfTemplate({ basePdf: {}, schemas: [Array.from({ length: 301 }, () => ({}))] }).valid).toBe(false);
  });

  it("rejects payloads larger than 256 KiB", () => {
    const oversized = {
      basePdf: {},
      schemas: [[{ name: "large", type: "text", position: { x: 10, y: 10 }, width: 80, height: 10, content: "x".repeat(270 * 1024) }]],
    };
    expect(validateCustomPdfTemplate(oversized)).toMatchObject({ valid: false });
  });

  it("rejects invalid base PDFs and malformed field geometry", () => {
    expect(validateCustomPdfTemplate({ basePdf: null, schemas: [[]] }).valid).toBe(false);
    expect(validateCustomPdfTemplate({ basePdf: {}, schemas: [[{ name: "x", type: "text" }]] }).valid).toBe(false);
    expect(validateCustomPdfTemplate({
      basePdf: {},
      schemas: [[{ name: "x", type: "text", position: { x: -1, y: 0 }, width: 10, height: 10 }]],
    }).valid).toBe(false);
  });

  it("accepts multipage templates with valid positioned fields", () => {
    const result = validateCustomPdfTemplate({
      basePdf: { width: 210, height: 297, padding: [10, 10, 10, 10] },
      schemas: [
        [{ name: "header", type: "text", position: { x: 10, y: 10 }, width: 80, height: 10 }],
        [{ name: "footer", type: "text", position: { x: 10, y: 10 }, width: 80, height: 10 }],
      ],
    });
    expect(result.valid).toBe(true);
  });

});
