import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("./workspace-module-rail.module.css", import.meta.url), "utf8");

describe("PACTORA module rail on compact screens", () => {
  it("switches to a single readable column on narrow phones", () => {
    expect(styles).toContain("@media (max-width: 400px)");
    expect(styles).toContain(".items { grid-template-columns: minmax(0, 1fr); }");
    expect(styles).toContain(".item, .active { min-height: 58px; gap: 10px; padding: 10px 12px; }");
  });

  it("increases label sizes and allows the detail text to wrap instead of clipping", () => {
    expect(styles).toContain(".copy strong { font-size: 11px; }");
    expect(styles).toContain(".copy small { font-size: 9px; }");
    expect(styles).toContain("font-size: 12px; white-space: normal;");
    expect(styles).toContain("font-size: 10px;");
    expect(styles).toContain("white-space: normal;");
    expect(styles).toContain("text-overflow: clip;");
  });

  it("preserves touch-sized links, keyboard focus, reduced motion and forced-colors", () => {
    expect(styles).toContain("min-height: 58px;");
    expect(styles).toContain(":focus-visible");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain("@media (forced-colors: active)");
    expect(styles).toContain("outline: 2px solid Highlight;");
  });
});
