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
      "../workspace-interaction-polish.css",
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
    const interaction = layoutSource.indexOf("../workspace-interaction-polish.css");

    expect(shared).toBeGreaterThan(-1);
    expect(visual).toBeGreaterThan(shared);
    expect(dashboard).toBeGreaterThan(visual);
    expect(brand).toBeGreaterThan(dashboard);
    expect(premium).toBeGreaterThan(brand);
    expect(interaction).toBeGreaterThan(premium);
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



  it("gives mobile workspace controls comfortable touch targets", () => {
    const brandPath = resolve(dirname(layoutPath), "../workspace-brand-final.css");
    const brandStyles = readFileSync(brandPath, "utf8");

    expect(brandStyles).toContain("@media (max-width: 680px)");
    expect(brandStyles).toContain(".workspace-frame .workspace-nav-link");
    expect(brandStyles).toContain(".workspace-frame .workspace-global-actions");
    expect(brandStyles).toContain("min-height: 44px");
    expect(brandStyles).toContain("input:not([type=\"checkbox\"]):not([type=\"radio\"]):not([type=\"hidden\"])");
    expect(brandStyles).toContain("min-height: 104px");
    expect(brandStyles).toContain("scroll-margin-block: 12px");
  });

  it("standardizes workspace form controls and keyboard feedback without ignoring user preferences", () => {
    const interactionPath = resolve(dirname(layoutPath), "../workspace-interaction-polish.css");
    const interactionStyles = readFileSync(interactionPath, "utf8");

    expect(interactionStyles).toContain("var(--workspace-panel)");
    expect(interactionStyles).toContain("color-scheme: light");
    expect(interactionStyles).toContain("color-scheme: dark");
    expect(interactionStyles).toContain('input[type="checkbox"]');
    expect(interactionStyles).toContain('input[type="radio"]');
    expect(interactionStyles).toContain(':not([type="file"]):not([type="range"]):not([type="color"])');
    expect(interactionStyles).toContain('input[type="checkbox"]');
    expect(interactionStyles).toContain('input[type="radio"]');
    expect(interactionStyles).toContain("outline-offset: 2px");
    expect(interactionStyles).toContain("var(--workspace-accent)");
    expect(interactionStyles).toContain(":focus-visible");
    expect(interactionStyles).toContain('aria-disabled="true"');
    expect(interactionStyles).toContain("@media (max-width: 680px)");
    expect(interactionStyles).toContain("font-size: max(16px, 1em)");
    expect(interactionStyles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(interactionStyles).toContain("@media (forced-colors: active)");
  });

});
