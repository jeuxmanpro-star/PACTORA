import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const brand = readFileSync(new URL("./pactora-brand-unification.css", import.meta.url), "utf8");
const features = readFileSync(new URL("./fonctionnalites/features.css", import.meta.url), "utf8");

describe("PACTORA visual identity contract", () => {
  it("uses the graphite-and-red identity on the public site and primary actions", () => {
    expect(brand).toContain("--pactora-violet:#a92730");
    expect(brand).toContain("linear-gradient(112deg,#861e27 0%,#a92730 54%,#c9343a 100%)");
    expect(brand).toContain(".pactora-home { --home-accent:#a92730; }");
    expect(brand).toContain(".auth-v2 .auth-v2-submit");
    expect(brand).toContain("outline:3px solid #a92730");
  });

  it("keeps workspace, demo, loading and recovery surfaces aligned", () => {
    expect(brand).toContain(".demo-frame { --demo-accent:#a92730");
    expect(brand).toContain("--workspace-accent:#a92730");
    expect(brand).toContain("html[data-theme=\"dark\"] .workspace-frame");
    expect(brand).toContain(".workspace-route-error {");
    expect(brand).toContain(".workspace-loading-frame {");
    expect(brand).toContain(".pactora-global-error-card {");
    expect(features).toContain(".features-page { --features-accent:#a92730; }");
    expect(features).toContain("background:linear-gradient(145deg,#861e27,#c9343a)");
    expect(features).toContain("--features-accent:#f08a8d");
  });

  it("supports keyboard focus, mobile touch targets and reduced motion", () => {
    expect(brand).toContain("@media(max-width:700px)");
    expect(brand).toContain("min-height: 44px");
    expect(brand).toContain(":focus-visible");
    expect(brand).toContain("@media(prefers-reduced-motion:reduce)");
  });

  it("does not leave the rejected violet-blue palette in the final visual contract", () => {
    const finalContract = brand.slice(brand.lastIndexOf("/* PACTORA canonical identity contract"));
    expect(finalContract).not.toMatch(/#7428f7|#0550e8|#572bf2|#315eea|#b9a6ff/i);
    expect(finalContract).toContain("--pactora-violet:#a92730");
  });
});
