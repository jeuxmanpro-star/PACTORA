import { describe, expect, it } from "vitest";
import { buildChartGeometry } from "./chart-geometry";

const sample = [
  { key: "jan", label: "Jan", value: 2 },
  { key: "feb", label: "Fév", value: 5 },
  { key: "mar", label: "Mar", value: 3 },
];

describe("buildChartGeometry", () => {
  it("builds smooth line and closed area geometry", () => {
    const line = buildChartGeometry(sample, "line");
    const area = buildChartGeometry(sample, "area");
    expect(line.points).toHaveLength(3);
    expect(line.linePath).toContain("C");
    expect(area.areaPath).toContain("Z");
    expect(area.baseline).toBeGreaterThan(area.points[0].y);
  });

  it("builds a step path and bars with a shared baseline", () => {
    const step = buildChartGeometry(sample, "step");
    const bars = buildChartGeometry(sample, "bar");
    expect(step.linePath).toContain(" H ");
    expect(bars.bars).toHaveLength(3);
    expect(bars.bars[1].height).toBeGreaterThan(bars.bars[0].height);
    expect(bars.bars[0].y + bars.bars[0].height).toBe(bars.baseline);
    expect(bars.bars[0].x).toBeGreaterThanOrEqual(42);
    expect(bars.bars[2].x + bars.bars[2].width).toBeLessThanOrEqual(622);
  });

  it("handles empty and single-point series without NaN geometry", () => {
    expect(buildChartGeometry([], "line").linePath).toBe("");
    const single = buildChartGeometry([{ key: "only", label: "Unique", value: 2 }], "bar");
    expect(single.points[0].x).toBeGreaterThan(42);
    expect(single.points[0].y).toBeLessThan(single.baseline);
    expect(JSON.stringify(single)).not.toContain("NaN");
  });

  it("rejects negative values and invalid dimensions", () => {
    expect(() => buildChartGeometry([{ key: "bad", label: "Bad", value: -1 }], "line")).toThrow(RangeError);
    expect(() => buildChartGeometry(sample, "line", 0, 190)).toThrow(RangeError);
  });
});
