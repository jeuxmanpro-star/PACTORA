import { describe, expect, it } from "vitest";
import {
  buildHistogramBins, buildMonthlyBuckets, chartCatalog, formatChartValue, normalizeVisualizationPoints,
  suggestChartKinds, visualizationConfigSchema,
} from "./visualization";

describe("visualization catalog", () => {
  it("exposes broad chart families with a defined analytical purpose", () => {
    expect(chartCatalog.length).toBeGreaterThanOrEqual(20);
    expect(new Set(chartCatalog.map((item) => item.kind)).size).toBe(chartCatalog.length);
    expect(chartCatalog.every((item) => item.description.length > 10 && item.bestFor.length > 10)).toBe(true);
  });

  it("suggests charts from the analytical question, not appearance alone", () => {
    expect(suggestChartKinds("trend")).toContain("line");
    expect(suggestChartKinds("relationship")).toContain("scatter");
    expect(suggestChartKinds("flow")).toContain("funnel");
    expect(suggestChartKinds("detail")).toContain("table");
    expect(suggestChartKinds("composition")).toContain("donut");
    expect(suggestChartKinds("performance")).toContain("gauge");
  });

  it("rejects malformed configs and validates style options", () => {
    expect(visualizationConfigSchema.safeParse({ title: "Ventes", kind: "line", goal: "trend", period: "3m" }).success).toBe(true);
    expect(visualizationConfigSchema.safeParse({ title: "Objectif", kind: "gauge", goal: "performance", target: 0 }).success).toBe(false);
    expect(visualizationConfigSchema.safeParse({ title: "", kind: "unknown", goal: "trend" }).success).toBe(false);
  });

  it("drops invalid points and bounds untrusted input", () => {
    expect(normalizeVisualizationPoints([
      { label: "Janvier", value: 12 },
      { label: "Invalide", value: Number.NaN },
      { label: "Mars", value: 4 },
    ])).toHaveLength(2);
    expect(normalizeVisualizationPoints("not-an-array")).toEqual([]);
  });

  it("builds complete zero-filled monthly buckets", () => {
    expect(buildMonthlyBuckets(
      [{ date: "2026-01-04", value: 3 }, { date: "2026-03-18", value: 7 }],
      "2026-01-01", "2026-03-31",
    )).toEqual([
      { key: "2026-01", label: "janv", value: 3 },
      { key: "2026-02", label: "févr", value: 0 },
      { key: "2026-03", label: "mars", value: 7 },
    ]);
  });

  it("defaults curve interpolation to a smooth path", () => {
    const parsed = visualizationConfigSchema.parse({ title: "Évolution", kind: "line", goal: "trend" });
    expect(parsed.lineInterpolation).toBe("smooth");
  });

  it("builds complete histogram bins without losing observations", () => {
    const bins = buildHistogramBins([1, 2, 2, 3, 9, 10]);
    expect(bins.length).toBeGreaterThan(1);
    expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(6);
    expect(buildHistogramBins([5, 5, 5])).toEqual([{ start: 5, end: 5, count: 3 }]);
    expect(buildHistogramBins([Number.NaN, Number.POSITIVE_INFINITY])).toEqual([]);
  });

  it("formats values in a locale-aware way", () => {
    expect(formatChartValue(Number.NaN)).toBe("—");
    expect(formatChartValue(1200)).toContain("1");
  });
});
