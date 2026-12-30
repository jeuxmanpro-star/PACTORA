import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const studio = readFileSync(new URL("./analytics-studio.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./analytics.css", import.meta.url), "utf8");
const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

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

  it("renders server-aggregated operation categories instead of inferring categories from recent descriptions", () => {
    expect(studio).toContain("operationMix: { label: string; value: number }[]");
    expect(studio).toContain("PactoraTreemap");
    expect(studio).toContain("items={operationMix}");
    expect(page).toContain("buildAnalyticsOperationMix(validDocuments, validExpenses)");
    expect(studio).not.toContain("item.category?.replaceAll");
    expect(studio).not.toContain('const label = item.description?.trim() || "Dépenses"');
  });

  it("exposes exact chart values to assistive technology and groups period controls", () => {
    expect(studio).toContain("chartSeriesDescription");
    expect(studio).toContain('aria-label={`${chart === "bar" ? "Histogramme"');
    expect(studio).toContain("Carte thermique des documents et dépenses par mois.");
    expect(studio).toContain('role="group" aria-label="Période"');
  });

  it("keeps advanced visualizations horizontally safe on narrow screens", () => {
    expect(styles).toContain(".analytics-advanced-grid .pc-heatmap{min-width:460px}");
    expect(styles).toContain("@media(max-width:620px)");
  });
});
