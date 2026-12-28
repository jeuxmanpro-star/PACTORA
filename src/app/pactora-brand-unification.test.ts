import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const brand = readFileSync(new URL("./pactora-brand-unification.css", import.meta.url), "utf8");
describe("PACTORA public brand consistency", () => {
  it("uses the workspace violet and blue identity on the public landing page", () => {
    expect(brand).toContain(".pactora-home { --home-accent:#572bf2; }");
    expect(brand).toContain("linear-gradient(112deg,#572bf2,#315eea)");
  });
  it("keeps authentication actions and focus states on the same accent", () => {
    expect(brand).toContain(".auth-v2 .auth-v2-submit");
    expect(brand).toContain("border-color:#572bf2");
    expect(brand).toContain("outline:3px solid rgba(87,43,242,.16)");
  });
  it("provides dark theme, mobile and reduced-motion adaptations", () => {
    expect(brand).toContain('html[data-theme="dark"] .pactora-home');
    expect(brand).toContain("@media(max-width:700px)");
    expect(brand).toContain("@media(prefers-reduced-motion:reduce)");
  });
});
