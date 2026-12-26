import { describe, expect, it } from "vitest";
import { encodeThermalRaster } from "./thermal-printer";

describe("encodeThermalRaster", () => {
  it("encodes black and white pixels in ESC/POS raster order", () => {
    const data = new Uint8ClampedArray([
      0, 0, 0, 255, 255, 255, 255, 255,
      255, 255, 255, 255, 0, 0, 0, 255,
    ]);
    const bytes = encodeThermalRaster({ width: 2, height: 2, data }, { cut: false, feedLines: 0 });
    expect(Array.from(bytes.slice(0, 10))).toEqual([0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 1, 0, 2, 0]);
    expect(Array.from(bytes.slice(10, 12))).toEqual([0x80, 0x40]);
    expect(Array.from(bytes.slice(-3))).toEqual([0x1b, 0x64, 0]);
  });

  it("composites transparent pixels onto white paper", () => {
    const data = new Uint8ClampedArray([0, 0, 0, 0]);
    const bytes = encodeThermalRaster({ width: 1, height: 1, data }, { cut: false, feedLines: 0 });
    expect(bytes[10]).toBe(0);
  });

  it("adds feed and partial-cut commands by default", () => {
    const data = new Uint8ClampedArray(8 * 4);
    const bytes = encodeThermalRaster({ width: 8, height: 1, data });
    expect(Array.from(bytes.slice(-7))).toEqual([0x1b, 0x64, 3, 0x1d, 0x56, 0x42, 0]);
  });

  it("rejects invalid image dimensions and incomplete pixel data", () => {
    expect(() => encodeThermalRaster({ width: 7, height: 1, data: new Uint8ClampedArray(28) })).toThrow();
    expect(() => encodeThermalRaster({ width: 8, height: 1, data: new Uint8ClampedArray(4) })).toThrow();
  });
});
