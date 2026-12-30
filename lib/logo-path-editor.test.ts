import { describe, expect, it } from "vitest";
import {
  parseEditableSvgPath,
  serializeEditableSvgPath,
  updateEditableSvgPathPoint,
} from "./logo-path-editor";

describe("logo path editor", () => {
  it("parses cubic Bézier anchors and both control handles", () => {
    expect(parseEditableSvgPath("M 10 20 C 30 40 50 60 70 80")).toEqual({
      start: { x: 10, y: 20 },
      segments: [{
        type: "cubic",
        control1: { x: 30, y: 40 },
        control2: { x: 50, y: 60 },
        end: { x: 70, y: 80 },
      }],
    });
  });

  it("round-trips cubic paths without losing their control points", () => {
    const path = "M 10 20 C 30 40 50 60 70 80";
    const parsed = parseEditableSvgPath(path)!;
    expect(parseEditableSvgPath(serializeEditableSvgPath(parsed))).toEqual(parsed);
  });

  it("moves a cubic control handle without changing its anchors", () => {
    const parsed = parseEditableSvgPath("M 10 20 C 30 40 50 60 70 80")!;
    const updated = updateEditableSvgPathPoint(parsed, { segmentIndex: 0, handle: "control1" }, { x: 35, y: 45 });
    expect(updated.segments[0]).toMatchObject({
      control1: { x: 35, y: 45 },
      control2: { x: 50, y: 60 },
      end: { x: 70, y: 80 },
    });
    expect(updated.start).toEqual({ x: 10, y: 20 });
  });

  it("rejects unsupported commands and malformed coordinate groups", () => {
    expect(parseEditableSvgPath("M 0 0 A 20 20 0 0 1 40 40")).toBeNull();
    expect(parseEditableSvgPath("M 0 0 C 1 2 3")).toBeNull();
  });
});
