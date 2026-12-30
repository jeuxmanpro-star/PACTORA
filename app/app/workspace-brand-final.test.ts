import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const finish = readFileSync(new URL("../workspace-brand-final.css", import.meta.url), "utf8");

describe("final workspace visual identity", () => {
  it("loads the brand finish after the legacy workspace refresh layers", () => {
    const experience = layout.indexOf("../workspace-experience.css");
    const refresh = layout.indexOf("../workspace-visual-refresh.css");
    const dashboard = layout.indexOf("../workspace-dashboard-finish.css");
    const brand = layout.indexOf("../workspace-brand-final.css");
    expect(experience).toBeGreaterThanOrEqual(0);
    expect(refresh).toBeGreaterThan(experience);
    expect(dashboard).toBeGreaterThan(refresh);
    expect(brand).toBeGreaterThan(dashboard);
  });

  it("uses the official mark palette on neutral light and dark surfaces", () => {
    expect(finish).toContain("--workspace-accent: #4722d9");
    expect(finish).toContain("--workspace-accent-strong: #174fdc");
    expect(finish).toContain("--workspace-bg: #f6f6f4");
    expect(finish).toContain("--workspace-bg: #17191d");
    expect(finish).toContain("--workspace-panel: #202328");
    expect(finish).toContain("--workspace-accent-soft: #2b3038");
    expect(finish).not.toContain("#2b2740");
  });

  it("keeps focus, reduced-motion and forced-colors states available", () => {
    expect(finish).toContain(":focus-visible");
    expect(finish).toContain("prefers-reduced-motion: reduce");
    expect(finish).toContain("forced-colors: active");
    expect(finish).toContain("outline: 2px solid Highlight");
  });

  it("does not apply brand gradients to the workspace background", () => {
    expect(finish).not.toContain("radial-gradient");
    expect(finish).toContain("background: var(--workspace-bg)");
  });
});
