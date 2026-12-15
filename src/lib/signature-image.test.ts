import { describe, expect, it } from "vitest";
import { removeSignaturePaper } from "./signature-image";

function makeImage(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
  }
  return data;
}

describe("removeSignaturePaper", () => {
  it("makes white paper transparent while retaining dark ink", () => {
    const source = makeImage(5, 5, (x, y) => x === 2 && y === 2 ? [20, 20, 20, 255] : [255, 255, 255, 255]);
    const result = removeSignaturePaper(source, 5, 5);
    expect(result.pixels[3]).toBe(0);
    expect(result.pixels[(2 * 5 + 2) * 4 + 3]).toBeGreaterThan(200);
    expect(result.inkPixels).toBeGreaterThan(0);
  });

  it("estimates warm paper rather than assuming pure white", () => {
    const source = makeImage(5, 5, (x, y) => x === 2 && y === 2 ? [70, 45, 30, 255] : [232, 224, 205, 255]);
    const result = removeSignaturePaper(source, 5, 5);
    expect(result.pixels[3]).toBe(0);
    expect(result.pixels[(2 * 5 + 2) * 4 + 3]).toBeGreaterThan(200);
  });

  it("honors an output ink color and source transparency", () => {
    const source = makeImage(3, 3, (x, y) => x === 1 && y === 1 ? [0, 0, 0, 128] : [255, 255, 255, 255]);
    const result = removeSignaturePaper(source, 3, 3, { inkColor: [180, 20, 30] });
    const offset = (1 * 3 + 1) * 4;
    expect(Array.from(result.pixels.slice(offset, offset + 3))).toEqual([180, 20, 30]);
    expect(result.pixels[offset + 3]).toBeLessThanOrEqual(128);
  });

  it("rejects invalid dimensions and mismatched buffers", () => {
    expect(() => removeSignaturePaper(new Uint8ClampedArray(4), 0, 1)).toThrow();
    expect(() => removeSignaturePaper(new Uint8ClampedArray(4), 2, 2)).toThrow();
  });

  it("rejects images whose border has no usable pixels", () => {
    const transparent = new Uint8ClampedArray(4 * 4 * 4);
    expect(() => removeSignaturePaper(transparent, 4, 4)).toThrow("Could not estimate");
  });
});
