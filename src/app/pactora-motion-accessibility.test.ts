import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const motionStyles = readFileSync(new URL("./pactora-motion.css", import.meta.url), "utf8");
const rootLayout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");

describe("accessibilité du système de mouvement PACTORA", () => {
  it("désactive les animations décoratives lorsque le mouvement réduit est demandé", () => {
    const reducedMotion = motionStyles.slice(motionStyles.lastIndexOf("@media(prefers-reduced-motion:reduce)"));
    expect(reducedMotion).toContain(".pm-loader i");
    expect(reducedMotion).toContain(".pm-skeleton");
    expect(reducedMotion).toContain(".pm-chart__path");
    expect(reducedMotion).toContain(".pm-bar-track i");
    expect(reducedMotion).toContain(".pc-progress-value");
    expect(reducedMotion).toContain("animation:none!important");
    expect(reducedMotion).toContain("transition:none!important");
  });

  it("conserve un état de chargement lisible sans animation", () => {
    const reducedMotion = motionStyles.slice(motionStyles.lastIndexOf("@media(prefers-reduced-motion:reduce)"));
    expect(reducedMotion).toContain("background:var(--pm-track,#e8e9ec)!important");
    expect(reducedMotion).toContain("stroke-dashoffset:0!important");
  });

  it("applique le choix de mouvement enregistré au document", () => {
    const provider = readFileSync(new URL("../components/motion/index.tsx", import.meta.url), "utf8");
    expect(provider).toContain("document.documentElement.dataset.motion=preference");
    expect(provider).toContain("[preference]");
  });

  it("respecte le choix manuel de mouvement réduit, même sans préférence système", () => {
    expect(motionStyles).toContain('html[data-motion="reduced"] *');
    expect(motionStyles).toContain("scroll-behavior: auto !important");
    expect(motionStyles).toContain("stroke-dashoffset: 0 !important");
  });

  it("restaure la préférence de mouvement avant le premier rendu interactif", () => {
    expect(rootLayout).toContain('localStorage.getItem("pactora-motion")');
    expect(rootLayout).toContain('savedMotion === "full" || savedMotion === "reduced"');
    expect(rootLayout).toContain('document.documentElement.dataset.motion = "system"');
    expect(rootLayout.indexOf('id="pactora-theme-preference"')).toBeLessThan(rootLayout.indexOf("<body>"));
  });
});
