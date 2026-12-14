import { describe, expect, it } from "vitest";
import {
  getPactoraPreviewImage,
  getPactoraPreviewVariant,
  PACTORA_PREVIEW_VARIANTS,
} from "./pactora-preview-variants";

describe("PACTORA brand preview variants", () => {
  it("contains nine unique source artworks from the supplied archive", () => {
    expect(PACTORA_PREVIEW_VARIANTS).toHaveLength(9);
    expect(new Set(PACTORA_PREVIEW_VARIANTS).size).toBe(9);
  });

  it("assigns the same seed to the same image on every run", () => {
    expect(getPactoraPreviewVariant("https://example.com/report")).toBe(
      getPactoraPreviewVariant("https://example.com/report"),
    );
    expect(getPactoraPreviewImage("https://example.com/report")).toBe(
      PACTORA_PREVIEW_VARIANTS[getPactoraPreviewVariant("https://example.com/report")],
    );
  });

  it("distributes a representative URL set across multiple variants", () => {
    const variants = new Set(
      Array.from({ length: 100 }, (_, index) =>
        getPactoraPreviewVariant("https://example.com/resource/" + index),
      ),
    );
    expect(variants.size).toBeGreaterThanOrEqual(7);
  });

  it("always returns a valid index", () => {
    for (const seed of ["", "a", "PACTORA", "https://example.com/a?b=c"]) {
      expect(getPactoraPreviewVariant(seed)).toBeGreaterThanOrEqual(0);
      expect(getPactoraPreviewVariant(seed)).toBeLessThan(PACTORA_PREVIEW_VARIANTS.length);
    }
  });
});
