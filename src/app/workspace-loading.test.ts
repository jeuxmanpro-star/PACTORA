import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const loadingStyles = readFileSync(new URL("./workspace-loading.css", import.meta.url), "utf8");
const rootLayout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const rootLoading = readFileSync(new URL("./loading.tsx", import.meta.url), "utf8");

describe("workspace loading experience", () => {
  it("loads the branded skeleton stylesheet globally", () => {
    expect(rootLayout).toContain('import "./workspace-loading.css";');
  });

  it("announces the pending workspace state without exposing decorative skeletons", () => {
    expect(rootLoading).toContain('aria-busy="true"');
    expect(rootLoading).toContain('role="status" aria-atomic="true"');
    expect(rootLoading).toContain("Préparation de votre espace");
    expect(rootLoading).toContain('aria-hidden="true"');
  });

  it("uses the official neutral and violet brand palette in light and dark themes", () => {
    expect(loadingStyles).toContain("--workspace-bg: #f8f9fc");
    expect(loadingStyles).toContain("--workspace-accent: #4722d9");
    expect(loadingStyles).toContain("--workspace-bg: #17191d");
    expect(loadingStyles).toContain("--workspace-accent: #b9a6ff");
    expect(loadingStyles).not.toContain("#758579");
    expect(loadingStyles).not.toContain("#f6f4ef");
    expect(loadingStyles).not.toContain("#111522");
    expect(loadingStyles).not.toContain("#191f30");
    expect(loadingStyles).toContain("--workspace-panel: #202328");
  });

  it("provides an animated progress affordance and a reduced-motion fallback", () => {
    expect(loadingStyles).toContain("pactora-loading-progress");
    expect(loadingStyles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(loadingStyles).toContain("animation: none !important");
  });
});
