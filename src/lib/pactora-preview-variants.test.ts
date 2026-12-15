import { describe, expect, it } from "vitest";
import { PACTORA_PREVIEW_VARIANTS, pactoraPreviewVariantIndex, selectPactoraPreviewVariant } from "./pactora-preview-variants";

describe("PACTORA preview visual selection", () => {
  it("always selects the same visual for the same URL", () => {
    const url = "https://example.com/contracts/42";
    expect(selectPactoraPreviewVariant(url)).toEqual(selectPactoraPreviewVariant(url));
  });

  it("maps every result into the nine available visuals", () => {
    for (const url of [
      "https://a.example/", "https://b.example/", "https://c.example/",
      "https://d.example/", "https://e.example/", "https://f.example/",
      "https://g.example/", "https://h.example/", "https://i.example/",
    ]) {
      expect(pactoraPreviewVariantIndex(url)).toBeGreaterThanOrEqual(0);
      expect(pactoraPreviewVariantIndex(url)).toBeLessThan(PACTORA_PREVIEW_VARIANTS.length);
    }
  });

  it("distributes a stable sample across all nine visuals", () => {
    const selected = new Set(Array.from({ length: 100 }, (_, index) =>
      pactoraPreviewVariantIndex(`https://example.com/contracts/${index}`),
    ));
    expect(selected.size).toBe(9);
  });

  it("uses nine distinct asset paths", () => {
    expect(new Set(PACTORA_PREVIEW_VARIANTS).size).toBe(9);
    expect(PACTORA_PREVIEW_VARIANTS).toHaveLength(9);
  });

  it("returns a stable public asset path", () => {
    expect(selectPactoraPreviewVariant("https://example.com/").src)
      .toMatch(/^\/brand\/link-preview-variants\/pactora-preview-0[1-9]\.png$/);
  });
});
