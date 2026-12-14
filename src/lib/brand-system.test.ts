import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const globalStyles = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
const organizationSettingsStyles = readFileSync(
  resolve(process.cwd(), "src/app/app/[organizationId]/organization-settings.module.css"),
  "utf8",
);

describe("PACTORA visual identity", () => {
  it("uses the mineral light/dark workspace surfaces and sage accent", () => {
    expect(globalStyles).toContain("--paper: #f6f4ef;");
    expect(globalStyles).toContain("--workspace-accent: #758579;");
    expect(globalStyles).toContain("--workspace-accent: #a4b2a5;");
    expect(globalStyles).toContain("--brand-clay: #a66e58;");
  });

  it("reserves aubergine for a small chart accent rather than broad surfaces", () => {
    expect(globalStyles).toContain("--brand-aubergine: #5539c8;");
    expect(globalStyles).toContain("--pulse-end: var(--brand-aubergine);");
    expect(globalStyles).not.toMatch(/background:\s*(?:#5539c8|var\(--brand-aubergine\))/i);
  });

  it("does not reintroduce the previous violet/blue SaaS palette", () => {
    const legacyPalette = /#6848d8|#2868d8|#9b86f0|#b6a7ff|#b6a8f0|#a995ff|#6d9cf3|#6889c9|#7b69c7|#8774d0/i;
    expect(globalStyles).not.toMatch(legacyPalette);
    expect(globalStyles).not.toMatch(/--brand-violet|--brand-blue/);
    expect(organizationSettingsStyles).not.toMatch(legacyPalette);
    expect(organizationSettingsStyles).toContain("var(--workspace-accent, #758579)");
  });
});
