import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("./activity-signature-chart.module.css", import.meta.url), "utf8");

describe("ActivitySignatureChart responsive controls", () => {
  it("keeps the chart bounded inside narrow workspace columns", () => {
    expect(styles).toContain("box-sizing: border-box");
    expect(styles).toContain("width: 100%");
    expect(styles).toContain("min-width: 0");
  });

  it("provides a four-column touch-friendly chart selector on small screens", () => {
    expect(styles).toContain("@media (max-width: 480px)");
    expect(styles).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(styles).toContain("min-height: 44px");
    expect(styles).toContain("white-space: nowrap");
  });

  it("keeps keyboard focus visible on both chart controls", () => {
    expect(styles).toContain(".segment button:focus-visible, .themeSelect select:focus-visible");
    expect(styles).toContain("outline: 2px solid var(--chart-start)");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
