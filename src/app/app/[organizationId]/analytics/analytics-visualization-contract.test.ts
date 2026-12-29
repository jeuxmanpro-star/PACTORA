import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const studio = readFileSync(new URL("./analytics-studio.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./analytics.css", import.meta.url), "utf8");

describe("organization analytics visualization suite", () => {
  it("renders real monthly activity as a cumulative waterfall", () => {
    expect(studio).toContain("PactoraWaterfallChart");
    expect(studio).toContain("month.documents + month.expenseCount");
    expect(studio).toContain('label: "Total"');
  });

  it("renders a month-by-month document and expense heatmap", () => {
    expect(studio).toContain("PactoraHeatmap");
    expect(studio).toContain('rows={["Documents", "Dépenses"]}');
    expect(studio).toContain("columns={visible.map(month => month.label)}");
  });

  it("adds active-period coverage and normalized financial trend sparklines", () => {
    expect(studio).toContain("PactoraProgressRing");
    expect(studio).toContain("PactoraSparkline");
    expect(studio).toContain("revenueTrend");
    expect(studio).toContain("expenseTrend");
  });

  it("keeps advanced visualizations horizontally safe on narrow screens", () => {
    expect(styles).toContain(".analytics-advanced-grid .pc-heatmap{min-width:460px}");
    expect(styles).toContain("@media(max-width:620px)");
  });
});
