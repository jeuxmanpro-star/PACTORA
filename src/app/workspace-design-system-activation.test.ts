import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");

describe("PACTORA workspace design-system activation", () => {
  it("loads the authored visual system in a deterministic cascade", () => {
    const layers = [
      "./workspace-visual-refresh.css",
      "./workspace-dashboard-finish.css",
      "./workspace-experience.css",
      "./workspace-brand-final.css",
    ];
    const positions = layers.map((layer) => layout.indexOf(`import "${layer}";`));

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("keeps the canonical brand layer after the shared experience and dashboard layers", () => {
    expect(layout.indexOf('import "./workspace-brand-final.css";')).toBeGreaterThan(
      layout.indexOf('import "./workspace-experience.css";'),
    );
    expect(layout.indexOf('import "./workspace-brand-final.css";')).toBeGreaterThan(
      layout.indexOf('import "./workspace-dashboard-finish.css";'),
    );
  });
});
