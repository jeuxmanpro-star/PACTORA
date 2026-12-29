import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const brand = readFileSync(new URL("./pactora-brand-unification.css", import.meta.url), "utf8");
const features = readFileSync(new URL("./fonctionnalites/features.css", import.meta.url), "utf8");
const globalStyles = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const glassStyles = readFileSync(new URL("./pactora-glass.css", import.meta.url), "utf8");

describe("PACTORA visual identity contract", () => {
  it("uses the official violet-indigo-blue identity on public and primary surfaces", () => {
    expect(brand).toContain("--pactora-violet:#4722d9");
    expect(brand).toContain("--pactora-indigo:#4722d9");
    expect(brand).toContain("--pactora-blue:#174fdc");
    expect(brand).toContain("linear-gradient(112deg,#4722d9 0%,#4722d9 54%,#174fdc 100%)");
    expect(brand).toContain(".pactora-home { --home-accent:#4722d9; }");
    expect(brand).toContain(".auth-v2 .auth-v2-submit");
    expect(brand).toContain("outline:3px solid #4722d9");
  });

  it("keeps workspace, demo, loading and recovery surfaces aligned", () => {
    expect(brand).toContain(".demo-frame { --demo-accent:#4722d9");
    expect(brand).toContain("--workspace-accent:#4722d9");
    expect(brand).toContain("html[data-theme=\"dark\"] .workspace-frame");
    expect(brand).toContain(".workspace-route-error {");
    expect(brand).toContain(".workspace-loading-frame {");
    expect(brand).toContain(".pactora-global-error-kicker");
    expect(features).toContain(".features-page{--features-accent:var(--pactora-indigo,#4722d9);");
    expect(features).toContain("linear-gradient(145deg,#4722d9,#174fdc)");
    expect(features).toContain("--features-accent:#b9a6ff");
  });

  it("keeps dark surfaces neutral graphite instead of purple or warm brown", () => {
    expect(brand).toContain("--pactora-brand-soft: #2b3038");
    expect(brand).toContain("linear-gradient(132deg,#17191d 0%,#202328 58%,#252a32 100%)");
    expect(brand).not.toContain("#2d2845");
    expect(brand).not.toContain("#211d1e");
    expect(brand).not.toContain("#282122");
    expect(brand).not.toContain("#242021");
  });

  it("supports keyboard focus, mobile touch targets and reduced motion", () => {
    expect(brand).toContain("@media(max-width:700px)");
    expect(brand).toContain("min-height: 44px");
    expect(brand).toContain(":focus-visible");
    expect(brand).toContain("@media(prefers-reduced-motion:reduce)");
  });

  it("does not reintroduce superseded red or rose identity surfaces anywhere", () => {
    expect(brand).not.toMatch(/#c9343a|#a92730|#861e27|#fff0ef|#fff4f3|#fff5f4|#fff6f5|#fff8f7|#ffc0bd|#e5bfc0/i);
    expect(brand).not.toContain("rgba(134,30,39");
    expect(brand).not.toContain("rgba(240,138,141");
    expect(brand).not.toContain("graphite-and-red identity");
  });

  it("keeps keyboard focus indicators on the official brand accent", () => {
    const focusRules = [...globalStyles, ...glassStyles].join("\n").match(/[^{}]*(?::focus-visible|:focus)[^{}]*\{[^{}]*\}/g) ?? [];
    expect(focusRules.join("\n")).not.toMatch(/#c9343a|rgba\(201,\s*52,\s*58/i);
    expect(focusRules.join("\n")).not.toMatch(/var\(--brand-red/);
  });

  it("does not reintroduce the superseded red palette in the final identity contract", () => {
    const finalContract = brand.slice(brand.lastIndexOf("/* PACTORA canonical identity contract"));
    expect(finalContract).not.toMatch(/#a92730|#861e27|#c9343a|#f08a8d/i);
    expect(finalContract).toContain("--pactora-violet:#4722d9");
  });


  it("keeps hover and active states on the full official three-color ramp", () => {
    expect(brand).toContain(".pactora-home .home-primary:hover:not(:disabled)");
    expect(brand).toContain(".auth-v2 .auth-v2-submit:hover:not(:disabled)");
    expect(brand).toContain(".auth-liquid-v2-card .auth-v2-submit:hover:not(:disabled)");
    expect(brand).toContain(".demo-primary-button:hover");
    expect(brand).toContain("linear-gradient(112deg,#8547ff 0%,#6845ff 54%,#1766f2 100%)");
    expect(brand).toContain('html[data-theme="dark"] .workspace-frame :is(a,button,input,select,textarea):focus-visible');
    expect(brand).toContain("outline-color:#b9a6ff");
  });

});
