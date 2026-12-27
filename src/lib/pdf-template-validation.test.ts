import { describe, expect, it } from "vitest";
import { validateCustomPdfTemplate } from "./pdf-template-validation";

const validTemplate = {
  basePdf: { width: 210, height: 297, padding: [10, 10, 10, 10] },
  schemas: [[{ name: "document_number", type: "text", position: { x: 10, y: 10 }, width: 80, height: 10 }]],
};

describe("validateCustomPdfTemplate", () => {
  it("accepts a valid one-page PDF template", () => {
    expect(validateCustomPdfTemplate(validTemplate).valid).toBe(true);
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

  it("rejects unsupported PDF plugins and unsafe field names", () => {
    expect(validateCustomPdfTemplate({
      basePdf: {}, schemas: [[{ name: "field", type: "html", position: { x: 1, y: 1 }, width: 10, height: 10 }]],
    })).toMatchObject({ valid: false, message: "Un champ doit avoir un nom, un type, une position et des dimensions valides." });
    expect(validateCustomPdfTemplate({
      basePdf: {}, schemas: [[{ name: "field with spaces", type: "text", position: { x: 1, y: 1 }, width: 10, height: 10 }]],
    }).valid).toBe(false);
  });

  it("accepts native vector shapes in repeating static headers and footers", () => {
    const template = {
      basePdf: {
        width: 210, height: 297, padding: [10, 10, 10, 10],
        staticSchema: [
          { name: "header_rule", type: "line", position: { x: 10, y: 12 }, width: 190, height: 0.2 },
          { name: "brand_panel", type: "rectangle", position: { x: 10, y: 20 }, width: 30, height: 12 },
          { name: "seal_outline", type: "ellipse", position: { x: 170, y: 260 }, width: 20, height: 20 },
        ],
      },
      schemas: validTemplate.schemas,
    };
    expect(validateCustomPdfTemplate(template)).toMatchObject({ valid: true });
  });

  it("rejects duplicate field names within a page", () => {
    const field = { name: "amount", type: "text", position: { x: 1, y: 1 }, width: 10, height: 10 };
    expect(validateCustomPdfTemplate({ basePdf: {}, schemas: [[field, { ...field, position: { x: 20, y: 1 } }]] }))
      .toMatchObject({ valid: false, message: "Une page ne peut pas contenir deux champs portant le même nom." });
  });

  it("rejects invalid base PDFs and malformed field geometry", () => {
    expect(validateCustomPdfTemplate({ basePdf: null, schemas: [[]] }).valid).toBe(false);
    expect(validateCustomPdfTemplate({ basePdf: {}, schemas: [[{ name: "x", type: "text" }]] }).valid).toBe(false);
    expect(validateCustomPdfTemplate({
      basePdf: {},
      schemas: [[{ name: "x", type: "text", position: { x: -1, y: 0 }, width: 10, height: 10 }]],
    }).valid).toBe(false);
  });

  it("rejects page dimensions and fields extending beyond the page", () => {
    expect(validateCustomPdfTemplate({
      basePdf: { width: 210, height: 297 },
      schemas: [[{ name: "outside", type: "text", position: { x: 205, y: 10 }, width: 10, height: 5 }]],
    })).toMatchObject({ valid: false, message: "Un champ dépasse les limites de la page PDF." });
    expect(validateCustomPdfTemplate({
      basePdf: { width: 0, height: 297 },
      schemas: [[]],
    }).valid).toBe(false);
    expect(validateCustomPdfTemplate({
      basePdf: { width: 210, height: 297, padding: [10, -1, 10, 10] },
      schemas: [[]],
    }).valid).toBe(false);
  });

  it("accepts static headers and footers rendered on every generated page", () => {
    const result = validateCustomPdfTemplate({
      basePdf: {
        width: 210,
        height: 297,
        padding: [12, 12, 12, 12],
        staticSchema: [
          { name: "page_number", type: "text", content: "Page {currentPage} / {totalPages}", position: { x: 150, y: 282 }, width: 45, height: 8 },
          { name: "footer_note", type: "text", content: "Document généré avec Pactora", position: { x: 12, y: 282 }, width: 120, height: 8 },
        ],
      },
      schemas: [[], []],
    });
    expect(result.valid).toBe(true);
  });

  it("accepts a reusable image as a full-page static background", () => {
    const result = validateCustomPdfTemplate({
      basePdf: {
        width: 210,
        height: 297,
        padding: [12, 12, 12, 12],
        staticSchema: [{
          name: "asset_background",
          type: "image",
          content: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/",
          position: { x: 0, y: 0 },
          width: 210,
          height: 297,
          rotate: 0,
          opacity: 1,
          objectFit: "cover",
          readOnly: true,
        }],
      },
      schemas: [[{ name: "document_number", type: "text", position: { x: 10, y: 10 }, width: 80, height: 10 }]],
    });
    expect(result.valid).toBe(true);
  });

  it("rejects invalid static headers, footers and excessive static elements", () => {
    expect(validateCustomPdfTemplate({
      basePdf: {
        width: 210, height: 297,
        staticSchema: [{ name: "outside", type: "text", position: { x: 205, y: 10 }, width: 10, height: 5 }],
      },
      schemas: [[]],
    }).valid).toBe(false);
    expect(validateCustomPdfTemplate({
      basePdf: { width: 210, height: 297, staticSchema: Array.from({ length: 51 }, (_, i) => ({
        name: `static_${i}`, type: "text", position: { x: 1, y: 1 }, width: 2, height: 2,
      })) },
      schemas: [[]],
    }).valid).toBe(false);
  });


  it("accepts reusable image assets embedded in a template", () => {
    const result = validateCustomPdfTemplate({
      basePdf: { width: 210, height: 297, padding: [12, 12, 12, 12] },
      schemas: [[{
        name: "asset_0123456789ab",
        type: "image",
        content: "data:image/png;base64,iVBORw0KGgo=",
        position: { x: 15, y: 250 },
        width: 35,
        height: 25,
        rotate: 0,
        opacity: 1,
        objectFit: "contain",
      }]],
    });
    expect(result.valid).toBe(true);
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
