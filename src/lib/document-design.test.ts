import { describe, expect, it } from "vitest";
import {
  documentKinds, documentKindMeta, documentStyleIds, duplicateDocumentTemplate,
  getDefaultDocumentTemplate, getDocumentStylePalette, getDocumentStyleProfile, isTemplateCompatible, parseDocumentMiniChart, validateDocumentTemplate,
} from "./document-design";

describe("document design system", () => {
  it("defines distinct purposes and default layouts for each document family", () => {
    expect(documentKinds.length).toBeGreaterThanOrEqual(16);
    expect(documentStyleIds.length).toBeGreaterThanOrEqual(24);
    expect(new Set(documentKinds.map((kind) => documentKindMeta[kind].defaultStyle)).size).toBeGreaterThanOrEqual(10);
    expect(documentKindMeta.invoice.sections).not.toEqual(documentKindMeta.quote.sections);
    expect(documentKindMeta.receipt.pageSize).toBe("thermal");
    expect(getDefaultDocumentTemplate("receipt").layout.density).toBe("compact");
    expect(getDefaultDocumentTemplate("contract").layout.signatureLayout).toBe("stacked");
    expect(getDefaultDocumentTemplate("quote").layout.headerStyle).toBe("editorial");
    expect(getDefaultDocumentTemplate("quote").layout.density).toBe("spacious");
    expect(getDefaultDocumentTemplate("quote").typography.headingFont).toBe("Georgia");
    expect(documentKindMeta.contract.sections).toContain("clauses");
    expect(documentKindMeta.delivery_note.sections).toContain("ordered-delivered-items");
  });

  it("offers distinct editorial, business, technical and monochrome visual presets", () => {
    for (const style of ["modern", "classic", "executive", "artisan", "natural", "technical", "luxury", "monochrome"]) {
      expect(documentStyleIds).toContain(style);
      expect(getDocumentStylePalette(style as typeof documentStyleIds[number]).primary).toMatch(/^#[0-9a-fA-F]{6}$/);
      const profile = getDocumentStyleProfile(style as typeof documentStyleIds[number]);
      expect(profile.layout.headerStyle).toBeTruthy();
      expect(profile.typography.headingSize).toBeGreaterThanOrEqual(16);
      expect(profile.typography.bodySize).toBeGreaterThanOrEqual(8);
    }
  });

  it("creates a validated type-specific starting template", () => {
    for (const kind of documentKinds) {
      const template = getDefaultDocumentTemplate(kind);
      expect(template.documentType).toBe(kind);
      expect(template.blocks.length).toBeGreaterThan(0);
      expect(validateDocumentTemplate(template)).toEqual(template);
    }
  });

  it("validates bounded mini-chart payloads for document composition", () => {
    expect(parseDocumentMiniChart(JSON.stringify({ labels: ["A", "B"], values: [4, 9] }))).toEqual({ labels: ["A", "B"], values: [4, 9] });
    expect(parseDocumentMiniChart(JSON.stringify({ labels: ["A"], values: [Number.NaN] }))).toBeNull();
    expect(parseDocumentMiniChart(JSON.stringify({ labels: [""], values: [1] }))).toBeNull();
    expect(parseDocumentMiniChart(JSON.stringify({ labels: Array(13).fill("A"), values: Array(13).fill(1) }))).toBeNull();
  });

  it("prevents using a quote template for an invoice", () => {
    expect(isTemplateCompatible(getDefaultDocumentTemplate("quote"), "quote")).toBe(true);
    expect(isTemplateCompatible(getDefaultDocumentTemplate("quote"), "invoice")).toBe(false);
  });

  it("duplicates templates without carrying database identity or default status", () => {
    const source = getDefaultDocumentTemplate("invoice");
    const copy = duplicateDocumentTemplate({ ...source, id: "d1d0cfe0-1a5b-4b2a-8f5e-4d5a2f6e2c91", isDefault: true });
    expect(copy.id).toBeUndefined();
    expect(copy.isDefault).toBe(false);
    expect(copy.documentType).toBe("invoice");
  });

  it("rejects unsafe colors, out-of-range page settings and unsupported styles", () => {
    const template = getDefaultDocumentTemplate("invoice");
    expect(() => validateDocumentTemplate({ ...template, palette: { ...template.palette, primary: "url(javascript:alert(1))" } })).toThrow();
    expect(() => validateDocumentTemplate({ ...template, page: { ...template.page, margin: 100 } })).toThrow();
    expect(documentStyleIds).toContain(template.styleId);
  });
});
