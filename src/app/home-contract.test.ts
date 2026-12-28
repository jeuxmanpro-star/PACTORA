import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Static contracts complement, but do not replace, browser and accessibility QA.
const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./pactora-glass.css", import.meta.url), "utf8");

describe("contrats de la page d’accueil", () => {
  it("conserve des destinations réelles et des ancres correspondantes", () => {
    for (const path of ["/auth/sign-in", "/auth/sign-up", "#plateforme", "#approche"]) expect(page).toContain(`href="${path}"`);
    for (const id of ["plateforme", "approche"]) expect(page).toContain(`id="${id}"`);
  });
  it("présente les domaines réellement disponibles sans anciens statuts de développement", () => {
    for (const label of [
      "Illustration · données fictives",
      "Comptabilité & trésorerie",
      "Achats & fournisseurs",
      "Contrats & signatures",
      "Pilotage & outils",
    ]) expect(page).toContain(label);
    expect(page).toContain("EN DÉVELOPPEMENT");
    expect(page).toContain("EN PROJET");
    expect(styles).toContain("data:image/webp;base64,");
    expect(styles).toContain("Generated global-operations atmosphere");
    expect(page).toContain("ne sont pas présentées comme des fonctions déjà disponibles");
  });

  it("aligne les accents de l’interface publique sur le symbole violet-bleu PACTORA", () => {
    expect(styles).toContain("PACTORA identity alignment");
    expect(styles).toContain("--home-accent:#673de6");
    expect(styles).toContain("--workspace-accent:#6841df");
    expect(styles).toContain("linear-gradient(112deg,#382078");
    expect(styles).toContain("auth-liquid-v2-card .auth-v2-submit");
  });

  it("harmonise aussi le fond et les éléments décoratifs de l’authentification", () => {
    expect(styles).toContain("Authentication backdrop follows the official violet-blue identity");
    expect(styles).toContain("rgba(103,61,230,.22)");
    expect(styles).toContain("linear-gradient(132deg,#11122d 0%,#21164c 52%,#102d62 100%)");
    expect(styles).toContain("auth-liquid-v2-emblem-glow");
    expect(styles).toContain("rgba(173,158,255,.22)");
  });
  it("prévoit des surfaces opaques et les préférences d’accessibilité", () => {
    for (const feature of ["prefers-reduced-motion", "prefers-reduced-transparency", "prefers-contrast", "forced-colors", "@supports not", "focus-visible", 'data-theme="dark"']) expect(styles).toContain(feature);
  });
});
