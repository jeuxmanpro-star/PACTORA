import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dashboard = readFileSync(new URL("./[organizationId]/page.tsx", import.meta.url), "utf8");

describe("dashboard quick-action navigation", () => {
  it("uses consistent decorative SVG icons instead of font-dependent glyphs", () => {
    const quickActions = dashboard.split('className="workspace-quick-grid"')[1]?.split("</div>")[0] ?? "";
    expect(quickActions).toContain('aria-hidden="true"');
    expect((quickActions.match(/<svg\b/g) ?? []).length).toBe(4);
    expect(quickActions).not.toMatch(/>\s*[＋◎◫◇]\s*</u);
  });

  it("keeps each shortcut connected to its real workspace destination", () => {
    for (const label of [
      "Créer un document",
      "Gérer les contacts",
      "Suivre la trésorerie",
      "Explorer le Marketplace",
    ]) expect(dashboard).toContain(label);
    expect(dashboard).toContain('href="#operations"');
    expect(dashboard).toContain('href="#contacts"');
    expect(dashboard).toContain('/cash');
    expect(dashboard).toContain('/marketplace');
  });
});
