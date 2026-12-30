import { describe, expect, it } from "vitest";
import {
  documentTemplateCategories,
  getDocumentTemplate,
  getDocumentTemplateCategory,
  getDocumentTemplates,
  stampTemplatePresets,
} from "./document-template-catalog";

describe("PACTORA categorized template catalog", () => {
  it("provides at least 20 distinct document templates for every supported category", () => {
    for (const category of documentTemplateCategories) {
      const templates = getDocumentTemplates(category.id);
      expect(templates.length, category.label).toBeGreaterThanOrEqual(20);
      expect(new Set(templates.map((template) => template.id)).size).toBe(templates.length);
      expect(templates.every((template) => template.category === category.id)).toBe(true);
    }
  });

  it("keeps every template renderable with complete visual tokens", () => {
    for (const category of documentTemplateCategories) {
      for (const template of getDocumentTemplates(category.id)) {
        expect(template.name.length).toBeGreaterThan(0);
        expect(template.description.length).toBeGreaterThan(0);
        expect(template.accent).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(template.muted).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(template.paper).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(getDocumentTemplate(category.id, template.id)).toEqual(template);
      }
    }
  });

  it("maps existing commercial document types to the correct catalog category", () => {
    expect(getDocumentTemplateCategory("invoice")).toBe("invoice");
    expect(getDocumentTemplateCategory("credit_note")).toBe("invoice");
    expect(getDocumentTemplateCategory("quote")).toBe("quote");
    expect(getDocumentTemplateCategory("purchase_order")).toBe("purchase_order");
    expect(getDocumentTemplateCategory("delivery_note")).toBe("delivery_note");
    expect(getDocumentTemplateCategory("receipt")).toBe("receipt");
    expect(getDocumentTemplateCategory("voucher")).toBe("voucher");
    expect(getDocumentTemplateCategory("coupon")).toBe("coupon");
    expect(getDocumentTemplateCategory("deposit_slip")).toBe("deposit_slip");
    expect(getDocumentTemplateCategory("administrative")).toBe("administrative");
  });

  it("provides 50 reusable stamp presets with unique identifiers", () => {
    expect(stampTemplatePresets).toHaveLength(50);
    expect(new Set(stampTemplatePresets.map((preset) => preset.id)).size).toBe(50);
    expect(stampTemplatePresets.every((preset) => preset.name && preset.topLine && preset.centerText && preset.bottomLine)).toBe(true);
  });
});
