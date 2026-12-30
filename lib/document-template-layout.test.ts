import { describe, expect, it } from "vitest";
import { findFreeDocumentBlockPosition } from "./document-template-layout";

describe("findFreeDocumentBlockPosition", () => {
  it("places the first block inside the printable area on an empty page", () => {
    expect(findFreeDocumentBlockPosition([], 180, 30)).toEqual({ x: 12, y: 72 });
  });

  it("moves below an existing full-width field instead of overlapping it", () => {
    const position = findFreeDocumentBlockPosition([
      { position: { x: 12, y: 72 }, width: 180, height: 22 },
    ], 180, 30);
    expect(position).not.toBeNull();
    expect(position!.y).toBeGreaterThanOrEqual(96);
  });

  it("uses a free column when only the left side is occupied", () => {
    expect(findFreeDocumentBlockPosition([
      { position: { x: 12, y: 72 }, width: 80, height: 34 },
    ], 88, 30)).toEqual({ x: 97, y: 72 });
  });

  it("rejects blocks that cannot fit inside the printable bounds", () => {
    expect(findFreeDocumentBlockPosition([], 190, 30)).toBeNull();
    expect(findFreeDocumentBlockPosition([], 180, 210)).toBeNull();
    expect(findFreeDocumentBlockPosition([], 0, 20)).toBeNull();
  });

  it("ignores malformed geometry rather than blocking the entire page", () => {
    expect(findFreeDocumentBlockPosition([
      { position: { x: Number.NaN, y: 72 }, width: 180, height: 200 },
      { position: { x: 12, y: 72 }, width: Number.NaN, height: 30 },
    ], 180, 30)).toEqual({ x: 12, y: 72 });
  });

  it("supports custom printable bounds and spacing", () => {
    expect(findFreeDocumentBlockPosition([], 40, 20, {
      left: 5, top: 10, right: 100, bottom: 80, step: 10,
    })).toEqual({ x: 5, y: 10 });
  });
});
