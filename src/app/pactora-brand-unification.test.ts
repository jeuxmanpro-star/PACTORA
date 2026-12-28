import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const brand = readFileSync(new URL("./pactora-brand-unification.css", import.meta.url), "utf8");
const features = readFileSync(new URL("./fonctionnalites/features.css", import.meta.url), "utf8");
describe("PACTORA public brand consistency", () => {
  it("uses the graphite and red identity on the public landing page", () => {
    expect(brand).toContain(".pactora-home { --home-accent: #a92730; }");
    expect(brand).toContain("linear-gradient(112deg,#a92730,#c9343a)");
  });
  it("keeps authentication actions and focus states on the same accent", () => {
    expect(brand).toContain(".auth-v2 .auth-v2-submit");
    expect(brand).toContain("border-color:#a92730");
    expect(brand).toContain("outline:3px solid rgba(169,39,48,.16)");
  });
  it("provides dark theme, mobile and reduced-motion adaptations", () => {
    expect(brand).toContain('html[data-theme="dark"] .pactora-home');
    expect(brand).toContain("@media(max-width:700px)");
    expect(brand).toContain("@media(prefers-reduced-motion:reduce)");
    expect(brand).not.toMatch(/#7428f7|#0550e8|rgba\(116,40,247|rgba\(87,43,242/i);
  });

  it("keeps the public interactive demo on the official graphite-and-red identity and touch targets", () => {
    expect(brand).toContain(".demo-frame {");
    expect(brand).toContain("--demo-accent: var(--pactora-indigo, #a92730)");
    expect(brand).toContain("background: var(--pactora-gradient");
    expect(brand).toContain("min-height: 44px");
    expect(brand).toContain("scroll-snap-type: x proximity");
    expect(brand).toContain(".demo-frame :is(a,button,input,select,textarea):focus-visible");
    expect(brand).toContain("@media(prefers-reduced-motion:reduce)");
  });
  it("keeps the workspace shell and feature catalogue on the same brand system", () => {
    expect(brand).toContain("--workspace-accent:#a92730;");
    expect(brand).toContain("--workspace-bg:#f6f6f4;");
    expect(brand).toContain("html[data-theme=\"dark\"] .workspace-frame");
    expect(brand).toContain("outline:3px solid #a92730");
    expect(features).toContain("background:linear-gradient(145deg,#861e27,#c9343a)");
    expect(features).toContain("--features-accent:#f08a8d");
  });

});


describe("PACTORA brand token integrity", () => {
  it("keeps the final cascade on the official violet-indigo-blue palette", () => {
    const finalTokens = brand.slice(brand.lastIndexOf("/* Single source of truth"));
    expect(finalTokens).toContain("--pactora-violet:#7428f7");
    expect(finalTokens).toContain("--pactora-indigo:#572bf2");
    expect(finalTokens).toContain("--pactora-blue:#0550e8");
    expect(finalTokens).toContain("linear-gradient(112deg,#7428f7 0%,#572bf2 54%,#0550e8 100%)");
    expect(finalTokens).not.toMatch(/#a92730|#861e27|#c9343a/i);
  });
});
