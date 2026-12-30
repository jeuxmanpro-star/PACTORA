import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const loading = readFileSync(new URL("./loading.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../workspace-loading.css", import.meta.url), "utf8");

describe("workspace streaming fallback", () => {
  it("exposes a named busy landmark and a polite loading status", () => {
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('aria-label="Chargement de l’espace de travail"');
    expect(loading).toContain('role="status"');
    expect(loading).toContain("Chargement de votre espace de travail");
  });

  it("keeps decorative skeleton geometry out of the accessibility tree", () => {
    expect(loading).toContain('className="workspace-loading-sidebar" aria-hidden="true"');
    expect(loading).toContain('className="workspace-loading-topbar" aria-hidden="true"');
    expect(loading).toContain('className="workspace-loading-content" aria-hidden="true"');
  });

  it("uses the official violet-blue loading accent and supports dark mode", () => {
    expect(styles).toContain("#4722d9");
    expect(styles).toContain("#174fce");
    expect(styles).toContain('html[data-theme="dark"] .workspace-loading-frame');
  });

  it("respects reduced-motion preferences without removing loading feedback", () => {
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain(".workspace-loading-frame::before { animation: none");
    expect(styles).toContain("background: color-mix");
  });
});
