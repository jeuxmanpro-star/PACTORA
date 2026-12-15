import { describe, expect, it } from "vitest";
import { toPdfImagePlacement } from "./signature-pdf-placement";

describe("toPdfImagePlacement", () => {
  it("maps normalized top-left preview coordinates into PDF points", () => {
    expect(toPdfImagePlacement({
      centerX: .5, centerY: .75, widthRatio: .2,
      imageWidth: 200, imageHeight: 100, pageWidth: 600, pageHeight: 800,
    })).toEqual({ x: 240, y: 170, width: 120, height: 60 });
  });

  it("rejects invalid dimensions and out-of-range positions", () => {
    expect(() => toPdfImagePlacement({
      centerX: 1.2, centerY: .5, widthRatio: .2,
      imageWidth: 200, imageHeight: 100, pageWidth: 600, pageHeight: 800,
    })).toThrow();
  });
});
