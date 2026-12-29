import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const socialImage = readFileSync(new URL("./opengraph-image.tsx", import.meta.url), "utf8");
const icon = readFileSync(new URL("./icon.svg", import.meta.url), "utf8");
const maskableIcon = readFileSync(new URL("./icon-maskable.svg", import.meta.url), "utf8");
const appleIcon = readFileSync(new URL("./apple-icon.tsx", import.meta.url), "utf8");

describe("metadata publique et portée internationale", () => {
  it("présente PACTORA comme une plateforme de gestion pour entreprises et équipes", () => {
    expect(layout).toContain("plateforme de gestion sécurisée pour entreprises et équipes");
    expect(layout).toContain("applicationName: \"PACTORA\"");
    expect(layout).toContain("Gestion d’entreprise, facturation et documents");
  });

  it("ne limite pas les métadonnées globales à un pays ou une région", () => {
    expect(layout).not.toContain('"Burkina Faso"');
    expect(layout).not.toContain('"Afrique francophone"');
    expect(layout).not.toContain('locale: "fr_BF"');
    expect(layout).not.toContain("keywords: [");
  });

  it("conserve les cartes de partage social sans imposer une locale régionale", () => {
    expect(layout).toContain("openGraph: {");
    expect(layout).toContain("twitter: {");
    expect(layout).toContain('card: "summary_large_image"');
    expect(layout).not.toMatch(/locale:\s*["'][a-z]{2}_[A-Z]{2}["']/);
  });
});


describe("rendu des aperçus sociaux", () => {
  it("uses only flex alignment values supported by the Satori image renderer", () => {
    const supported = new Set(["stretch", "center", "flex-start", "flex-end", "baseline", "normal"]);
    const values = [...socialImage.matchAll(/alignItems:\s*["']([^"']+)["']/g)].map((match) => match[1]);
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((value) => supported.has(value))).toBe(true);
  });
});


describe("déclinaisons du symbole de marque", () => {
  it("aligne favicon, icône maskable et icône iOS sur les accents officiels", () => {
    for (const asset of [icon, maskableIcon, appleIcon]) {
      expect(asset).toContain("#4722D9");
      expect(asset).toContain("#174FDC");
      expect(asset).not.toContain("#572BF2");
      expect(asset).not.toContain("#315EEA");
    }
  });
});
