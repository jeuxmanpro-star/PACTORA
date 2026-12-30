import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./workspace-loading.css", import.meta.url), "utf8");
const globals = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

describe("PACTORA loading visual contract", () => {
  it("uses the official violet and blue brand accents instead of legacy metallic colors", () => {
    expect(css).toContain("linear-gradient(90deg, #4722d9 0%, #174fdc 58%, #8c7af0 100%)");
    expect(css).not.toContain("#b99a61");
  });

  it("keeps skeleton shimmer legible on dark surfaces", () => {
    expect(css).toContain('html[data-theme="dark"] .pm-skeleton');
    expect(css).toContain("var(--pm-panel)");
    expect(css).toContain("var(--pm-accent)");
  });

  it("provides a non-animated forced-colors fallback", () => {
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("background: Canvas");
    expect(css).toContain("border: 1px solid CanvasText");
  });
  it("keeps the legacy route loader aligned with the canonical brand in both themes", () => {
    expect(globals).toContain("linear-gradient(90deg,#4722d9 0%,#174fdc 58%,#8c7af0 100%)");
    expect(globals).not.toContain(".workspace-loading-progress span { display:block; width:38%; height:100%; border-radius:inherit; background:linear-gradient(90deg,#4722d9,#b99a61)");
    expect(globals).toContain("--workspace-bg: #17191d; --workspace-panel: #202328; --workspace-ink: #f4f5f7");
    expect(globals).not.toContain("--workspace-bg: #1b1d1b; --workspace-panel: #242724; --workspace-ink: #eeede6");
  });

});
