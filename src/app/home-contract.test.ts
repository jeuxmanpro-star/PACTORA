import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Static contracts complement, but do not replace, browser and accessibility QA.
const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const sitemap = readFileSync(new URL("./sitemap.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./pactora-glass.css", import.meta.url), "utf8");
const brand = readFileSync(new URL("./pactora-brand-unification.css", import.meta.url), "utf8");
const socialImage = readFileSync(new URL("./opengraph-image.tsx", import.meta.url), "utf8");
const manifest = readFileSync(new URL("./manifest.ts", import.meta.url), "utf8");
const motion = readFileSync(new URL("./pactora-motion.css", import.meta.url), "utf8");
const authFrame = readFileSync(new URL("./auth/auth-frame.tsx", import.meta.url), "utf8");
const accessibility = readFileSync(new URL("./pactora-accessibility.css", import.meta.url), "utf8");
const institutional = readFileSync(new URL("./home-institutional.css", import.meta.url), "utf8");
const featuresPage = readFileSync(new URL("./fonctionnalites/page.tsx", import.meta.url), "utf8");
const featuresStyles = readFileSync(new URL("./fonctionnalites/features.css", import.meta.url), "utf8");

describe("contrats de la page d’accueil", () => {
  it("conserve des destinations réelles et des ancres correspondantes", () => {
    for (const path of ["/auth/sign-in", "/auth/sign-up", "/fonctionnalites", "#plateforme", "#approche"]) expect(page).toContain(`href="${path}"`);
    for (const id of ["plateforme", "approche", "pour-qui", "abonnement", "denix", "faq"]) expect(page).toContain(`id="${id}"`);
  });
  it("présente un catalogue de fonctionnalités avec marque officielle, thème et navigation accessible", () => {
    expect(featuresPage).toContain("<PactoraMark size={38}/>");
    expect(featuresPage).toContain("<ThemeSwitch />");
    expect(featuresPage).toContain("id=\"features-main\"");
    expect(featuresPage).toContain("Passer au contenu");
    expect(featuresPage).toContain('canonical: "/fonctionnalites"');
    expect(featuresPage).toContain("openGraph:");
    expect(featuresStyles).toContain(".features-skip-link:focus");
    expect(featuresStyles).toContain("background:var(--paper,#fbfbfa)");
    expect(featuresStyles).toContain("--features-accent:var(--pactora-indigo,#4722d9)");
    expect(featuresStyles).toContain("focus-visible");
    expect(featuresStyles).toContain("prefers-reduced-motion");
  });

  it("expose le catalogue fonctionnel dans le sitemap public", () => {
    expect(sitemap).toContain('`${origin}/fonctionnalites`');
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

  it("aligne les accents publics sur la palette officielle violet-indigo-bleu", () => {
    expect(brand).toContain("--pactora-violet:#4722d9");
    expect(brand).toContain("--pactora-indigo:#4722d9");
    expect(brand).toContain("--pactora-blue:#174fdc");
    expect(brand).toContain("--home-accent:#4722d9;");
    expect(brand).toContain("--workspace-accent:#4722d9");
    expect(brand).toContain("background:var(--pactora-gradient)");
    expect(styles).toContain("auth-liquid-v2-card .auth-v2-submit");
    expect(manifest).toContain('theme_color: "#FBFBFA"');
    expect(brand).toContain("--demo-accent:#4722d9");
  });

  it("harmonise aussi le fond et les éléments décoratifs de l’authentification", () => {
    expect(styles).toContain("Auth glass scene: keep refraction and depth");
    expect(brand).toContain("rgba(49,94,234,.12)");
    expect(brand).toContain("linear-gradient(132deg,#17191d 0%,#202328 58%,#252a32 100%)");
    expect(brand).not.toContain("#242021");
    expect(styles).toContain("auth-liquid-v2-emblem-glow");
    expect(brand).toContain("rgba(87,43,242,.2)");
  });
  it("utilise des icônes SVG cohérentes et une animation de marque discrète", () => {
    expect(page).toContain("function ShowcaseNavIcon");
    expect(page).toContain("showcaseNavigation.map");
    expect(page).toContain('<PactoraMark size={42} animated />');
    expect(authFrame).toContain('<PactoraMark size={42} animated />');
    expect(motion).toContain("--pm-accent:var(--workspace-accent,var(--pactora-indigo,#4722d9))");
    expect(motion).toContain("prefers-reduced-motion");
  });

  it("présente l'identité Denix Production, les publics, l'abonnement et une FAQ sans inventer de preuves commerciales", () => {
    for (const phrase of ["Denix Production", "Pourquoi un", "abonnement", "Entrepreneurs & TPE", "Associations & projets", "Questions fréquentes", "prix fictif", "données fictives"]) expect(page.toLowerCase()).toContain(phrase.toLowerCase());
    expect(page).toContain('parentOrganization: { "@type": "Organization", name: "Denix Production" }');
    expect(institutional).toContain(".home-subscription");
    expect(institutional).toContain(".home-faq-list");
    expect(institutional).toContain("@media (max-width:620px)");
    expect(institutional).toContain("prefers-reduced-motion");
  });

  it("génère une image sociale avec les valeurs d’alignement prises en charge par Satori", () => {
    expect(socialImage).toContain('alignItems: "center"');
    expect(socialImage).toContain('backgroundColor: "#F7F8FC"');
    expect(socialImage).toContain('color: "#111B38"');
    expect(socialImage).not.toContain('alignItems: "end"');
  });

  it("utilise un indicateur de focus global dans la palette officielle, y compris en thème sombre", () => {
    expect(accessibility).toContain("--pactora-focus-ring: #4722d9");
    expect(accessibility).toContain("--pactora-focus-ring: #b9a6ff");
    expect(accessibility).toContain("outline: 3px solid var(--pactora-focus-ring)");
    expect(accessibility).not.toContain("var(--red, #c9343a)");
    expect(accessibility).toContain("outline-color: Highlight");
  });

  it("prévoit des surfaces opaques et les préférences d’accessibilité", () => {
    for (const feature of ["prefers-reduced-motion", "prefers-reduced-transparency", "prefers-contrast", "forced-colors", "@supports not", "focus-visible", 'data-theme="dark"']) expect(styles).toContain(feature);
  });
});
