import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const rootLayout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const workspaceLayout = readFileSync(new URL("./app/layout.tsx", import.meta.url), "utf8");
const dashboardPage = readFileSync(new URL("./app/[organizationId]/page.tsx", import.meta.url), "utf8");
const premiumDashboard = readFileSync(new URL("./workspace-dashboard-premium.css", import.meta.url), "utf8");

describe("PACTORA workspace design-system activation", () => {
  it("loads workspace-only visual layers once, inside the authenticated app route tree", () => {
    const layers = [
      "../workspace-experience.css",
      "../workspace-visual-refresh.css",
      "../workspace-dashboard-finish.css",
      "../workspace-brand-final.css",
      "../workspace-dashboard-premium.css",
    ];
    const positions = layers.map((layer) => workspaceLayout.indexOf(`import "${layer}";`));

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));

    for (const layer of [
      "./workspace-visual-refresh.css",
      "./workspace-dashboard-finish.css",
      "./workspace-experience.css",
      "./workspace-brand-final.css",
      "./workspace-dashboard-premium.css",
    ]) {
      expect(rootLayout).not.toContain(`import "${layer}";`);
    }
    expect(dashboardPage).toContain('className="workspace-content workspace-dashboard"');
  });

  it("keeps the canonical brand and premium dashboard layer at the end of the cascade", () => {
    expect(workspaceLayout.indexOf('import "../workspace-brand-final.css";')).toBeGreaterThan(
      workspaceLayout.indexOf('import "../workspace-experience.css";'),
    );
    expect(workspaceLayout.indexOf('import "../workspace-dashboard-premium.css";')).toBeGreaterThan(
      workspaceLayout.indexOf('import "../workspace-brand-final.css";'),
    );
    expect(premiumDashboard).toContain('html[data-theme="dark"]');
    expect(premiumDashboard).toContain("@media (max-width: 680px)");
    expect(premiumDashboard).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
