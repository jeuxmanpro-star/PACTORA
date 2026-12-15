import { describe, expect, it } from "vitest";
import { removeSignaturePaper } from "./signature-image";

function image(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    data.set(pixel(x, y), (y * width + x) * 4);
  }
  return data;
}

describe("removeSignaturePaper", () => {
  it("makes uniform white paper transparent and preserves dark ink", () => {
    const source = image(5, 5, (x, y) => x === 2 && y === 2 ? [20, 20, 20, 255] : [255, 255, 255, 255]);
    const result = removeSignaturePaper(source, 5, 5);
    expect(result.pixels[3]).toBe(0);
    expect(result.pixels[(2 * 5 + 2) * 4 + 3]).toBeGreaterThan(200);
    expect(result.inkPixels).toBeGreaterThan(0);
  });

  it("estimates warm paper instead of assuming pure white", () => {
    const source = image(5, 5, (x, y) => x === 2 && y === 2 ? [70, 45, 30, 255] : [232, 224, 205, 255]);
    const result = removeSignaturePaper(source, 5, 5);
    expect(result.pixels[3]).toBe(0);
    expect(result.pixels[(2 * 5 + 2) * 4 + 3]).toBeGreaterThan(200);
  });

  it("preserves transparency from the original image", () => {
    const source = image(3, 3, (x, y) => x === 1 && y === 1 ? [20, 20, 20, 120] : [255, 255, 255, 255]);
    const result = removeSignaturePaper(source, 3, 3);
    expect(result.pixels[(1 * 3 + 1) * 4 + 3]).toBeLessThanOrEqual(120);
  });

  it("rejects invalid dimensions and buffers", () => {
    expect(() => removeSignaturePaper(new Uint8ClampedArray(4), 0, 1)).toThrow();
    expect(() => removeSignaturePaper(new Uint8ClampedArray(4), 2, 2)).toThrow();
  });
});
