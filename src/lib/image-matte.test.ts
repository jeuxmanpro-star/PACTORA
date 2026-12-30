import { describe, expect, it } from "vitest";
import { compositeMatte, refineMatte } from "./image-matte";

describe("refineMatte", () => {
  it("preserves confident transparent and opaque pixels", () => {
    const source = new Uint8ClampedArray([
      0, 0, 0, 255,
      255, 255, 255, 255,
      255, 0, 0, 255,
    ]);
    const cutout = new Uint8ClampedArray([
      0, 0, 0, 0,
      240, 20, 20, 128,
      255, 0, 0, 255,
    ]);
    const result = refineMatte(source, cutout, 3, 1, { edgeStrength: 0, defringeStrength: 0 });
    expect(result[3]).toBe(0);
    expect(result[11]).toBe(255);
  });

  it("reduces background-colored fringe on a semi-transparent edge", () => {
    const source = new Uint8ClampedArray([
      0, 0, 255, 255,
      100, 40, 220, 255,
      255, 0, 0, 255,
    ]);
    const cutout = new Uint8ClampedArray([
      0, 0, 255, 0,
      100, 40, 220, 128,
      255, 0, 0, 255,
    ]);
    const result = refineMatte(source, cutout, 3, 1, { edgeStrength: 0, defringeStrength: 1 });
    expect(result[4]).toBeGreaterThan(cutout[4]);
    expect(result[6]).toBeLessThan(cutout[6]);
  });

  it("composites transparency over a custom background", () => {
    const cutout = new Uint8ClampedArray([255, 0, 0, 128, 0, 0, 255, 0]);
    const result = compositeMatte(cutout, [255, 255, 255]);
    expect(Array.from(result)).toEqual([255, 127, 127, 255, 255, 255, 255, 255]);
  });

  it("rejects mismatched image dimensions", () => {
    expect(() => refineMatte(new Uint8ClampedArray(4), new Uint8ClampedArray(8), 1, 1)).toThrow();
  });
});
