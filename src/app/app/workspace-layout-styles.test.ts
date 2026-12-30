import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const layoutPath = fileURLToPath(new URL("./layout.tsx", import.meta.url));
const layoutSource = readFileSync(layoutPath, "utf8");

describe("workspace global stylesheet entrypoint", () => {
  it("resolves every workspace stylesheet imported by the App Router layout", () => {
    const imports = [...layoutSource.matchAll(/^import\s+["'](\.\.\/[^"']+\.css)["'];?$/gm)]
      .map((match) => match[1]);

    expect(imports).toEqual([
      "../workspace-experience.css",
      "../workspace-visual-refresh.css",
      "../workspace-dashboard-finish.css",
      "../workspace-brand-final.css",
      "../workspace-dashboard-premium.css",
    ]);

    for (const stylesheet of imports) {
      expect(
        existsSync(resolve(dirname(layoutPath), stylesheet)),
        `Missing workspace stylesheet: ${stylesheet}`,
      ).toBe(true);
    }
  });

  it("keeps the workspace style layers in their intended cascade order", () => {
    const shared = layoutSource.indexOf("../workspace-experience.css");
    const visual = layoutSource.indexOf("../workspace-visual-refresh.css");
    const dashboard = layoutSource.indexOf("../workspace-dashboard-finish.css");
    const brand = layoutSource.indexOf("../workspace-brand-final.css");
    const premium = layoutSource.indexOf("../workspace-dashboard-premium.css");

    expect(shared).toBeGreaterThan(-1);
    expect(visual).toBeGreaterThan(shared);
    expect(dashboard).toBeGreaterThan(visual);
    expect(brand).toBeGreaterThan(dashboard);
    expect(premium).toBeGreaterThan(brand);
  });

  it("provides visible keyboard focus and system reduced-motion fallbacks", () => {
    const visualPath = resolve(dirname(layoutPath), "../workspace-visual-refresh.css");
    const visualStyles = readFileSync(visualPath, "utf8");

    expect(visualStyles).toContain(":focus-visible");
    expect(visualStyles).toContain("@media (forced-colors: active)");
    expect(visualStyles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(visualStyles).toContain("min-height: 100svh");
    expect(visualStyles).toContain(".workspace-main-column");
  });


  it("keeps mobile workspace content clear of device safe areas and contains nav scrolling", () => {
    const brandPath = resolve(dirname(layoutPath), "../workspace-brand-final.css");
    const brandStyles = readFileSync(brandPath, "utf8");

    expect(brandStyles).toContain("env(safe-area-inset-top)");
    expect(brandStyles).toContain("env(safe-area-inset-bottom)");
    expect(brandStyles).toContain(".workspace-nav-disclosure[open] > .workspace-navigation");
    expect(brandStyles).toContain("overscroll-behavior-y: contain");
    expect(brandStyles).toContain("scrollbar-gutter: stable");
  });

});
