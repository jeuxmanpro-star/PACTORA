import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("./analytics.css", import.meta.url), "utf8");
const studio = readFileSync(new URL("./analytics-studio.tsx", import.meta.url), "utf8");

describe("analytics chart interaction polish", () => {
  it("announces the visible financial series with the correct pressed state", () => {
    expect(studio).toContain('aria-pressed={series !== "expenses"} onClick={() => setSeries(series === "revenue" ? "both" : "revenue")}');
    expect(studio).toContain('aria-pressed={series !== "revenue"} onClick={() => setSeries(series === "expenses" ? "both" : "expenses")}');
  });
  it("uses the official violet and blue accents instead of legacy bronze and sage", () => {
    expect(styles).toContain(".analytics-line-expenses{stroke:#174fdc}");
    expect(styles).toContain(".analytics-area-expenses{fill:#174fdc");
    expect(styles).toContain(".legend-expenses{background:#174fdc}");
    expect(styles).not.toContain("#8c9991");
    expect(styles).not.toContain("#9b8152");
    expect(studio).toContain('color="#174fdb"');
    expect(studio).not.toContain('color="#8c9991"');
  });

  it("rescales chart domains when a financial series is isolated", () => {
    expect(studio).toContain('const revenue = series === "expenses" ? 0n : BigInt(month.revenue);');
    expect(studio).toContain('const expenseTotal = series === "revenue" ? 0n : BigInt(month.expenses);');
    expect(studio).toContain('const combined = revenue + expenseTotal;');
    expect(studio).toContain('total affiché :');
    expect(studio).toContain('chartHeight(revenue,series === "revenue" ? revenue : revenue+expenseTotal)');
    expect(studio).toContain('chartHeight(expenseTotal,series === "expenses" ? expenseTotal : revenue+expenseTotal)');
  });

  it("provides comfortable touch targets and visible keyboard focus for chart controls", () => {
    expect(styles).toContain(".analytics-chart-types button,");
    expect(styles).toContain(".analytics-data-toggle {");
    expect(styles).toContain("min-height: 44px;");
    expect(styles).toContain(".analytics-export:focus-visible");
    expect(styles).toContain("outline-offset: 3px;");
  });

  it("respects reduced-motion preferences for animated chart elements", () => {
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain(".analytics-donut-revenue");
    expect(styles).toContain("animation: none !important;");
  });
});
