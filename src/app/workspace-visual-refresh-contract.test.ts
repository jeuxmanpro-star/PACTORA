import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const visualSystem = readFileSync(new URL("./workspace-visual-refresh.css", import.meta.url), "utf8");
const globalStyles = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const homeStyles = readFileSync(new URL("./home-institutional.css", import.meta.url), "utf8");
const glassStyles = readFileSync(new URL("./pactora-glass.css", import.meta.url), "utf8");
const workspaceBrandStyles = readFileSync(new URL("./workspace-brand-final.css", import.meta.url), "utf8");
const workspaceExperienceStyles = readFileSync(new URL("./workspace-experience.css", import.meta.url), "utf8");
const brandSystem = readFileSync(new URL("./pactora-brand-unification.css", import.meta.url), "utf8");
const accessibilitySystem = readFileSync(new URL("./pactora-accessibility.css", import.meta.url), "utf8");
const motionSystem = readFileSync(new URL("./pactora-motion.css", import.meta.url), "utf8");
const pdfTemplateStudio = readFileSync(new URL("./app/[organizationId]/template-studio/pdf-template-studio.tsx", import.meta.url), "utf8");
const chatStyles = readFileSync(new URL("./app/[organizationId]/chat/chat.css", import.meta.url), "utf8");
const accountingStyles = readFileSync(new URL("./app/[organizationId]/accounting/accounting.css", import.meta.url), "utf8");
const voucherStyles = readFileSync(new URL("./app/[organizationId]/vouchers/voucher-register.module.css", import.meta.url), "utf8");
const analyticsStyles = readFileSync(new URL("./app/[organizationId]/analytics/analytics.css", import.meta.url), "utf8");
const personalFinanceStyles = readFileSync(new URL("./app/personal-finance/personal-finance.css", import.meta.url), "utf8");
const crmStyles = readFileSync(new URL("./app/[organizationId]/crm/crm.css", import.meta.url), "utf8");
const stampStudioStyles = readFileSync(new URL("./app/[organizationId]/stamps/stamp-studio.module.css", import.meta.url), "utf8");
const receivablesStyles = readFileSync(new URL("./app/[organizationId]/receivables/receivables.css", import.meta.url), "utf8");
const documentPresentationStyles = readFileSync(new URL("./app/[organizationId]/documents/document-presentation-studio.module.css", import.meta.url), "utf8");
const documentPreviewStyles = readFileSync(new URL("./app/[organizationId]/files/document-file-preview.module.css", import.meta.url), "utf8");
const pdfEditorTheme = readFileSync(new URL("./app/[organizationId]/pdf-tools/editor/pdf-editor-tool.tsx", import.meta.url), "utf8");

const normalized = (source: string) => source.replace(/\r\n/g, "\n");
const navigationStyles = [globalStyles, visualSystem, glassStyles, workspaceBrandStyles, workspaceExperienceStyles];

type CssRule = { selectors: string[]; atRules: string[]; declarations: Array<{ name: string; value: string }> };

function normalizeAtRule(atRule: string) {
  return atRule.trim().replace(/\s+/g, " ").replace(/\s*\(\s*/g, " (").replace(/\s*:\s*/g, ": ").replace(/\s*\)/g, ")");
}

function parseCssRules(source: string, atRules: string[] = []): CssRule[] {
  const css = normalized(source).replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];
  let cursor = 0;

  while (cursor < css.length) {
    const open = css.indexOf("{", cursor);
    if (open < 0) break;
    const prelude = css.slice(cursor, open).trim();
    let depth = 1;
    let close = open + 1;
    while (close < css.length && depth > 0) {
      if (css[close] === "{") depth += 1;
      else if (css[close] === "}") depth -= 1;
      close += 1;
    }
    if (depth !== 0) break;

    const body = css.slice(open + 1, close - 1);
    if (prelude.startsWith("@")) {
      rules.push(...parseCssRules(body, [...atRules, normalizeAtRule(prelude)]));
    } else {
      const declarations = body.split(";").flatMap((declaration) => {
        const separator = declaration.indexOf(":");
        if (separator < 0) return [];
        return [{
          name: declaration.slice(0, separator).trim(),
          value: declaration.slice(separator + 1).trim(),
        }];
      });
      rules.push({
        selectors: prelude.split(",").map((selector) => selector.trim()),
        atRules,
        declarations,
      });
    }
    cursor = close;
  }

  return rules;
}

function cssPropertyValues(
  selector: string,
  property: string,
  options: { atRule?: string; sources?: string[] } = {},
) {
  const sources = options.sources ?? navigationStyles;
  const requiredAtRule = options.atRule ? normalizeAtRule(options.atRule) : null;
  return sources.flatMap((source) => parseCssRules(source))
    .filter((rule) => rule.selectors.includes(selector))
    .filter((rule) => requiredAtRule === null || rule.atRules.includes(requiredAtRule))
    .flatMap((rule) => rule.declarations)
    .filter((declaration) => declaration.name === property)
    .map((declaration) => declaration.value);
}


function luminance(hex: string) {
  const channels = hex.replace("#", "").match(/../g)?.map((channel) => parseInt(channel, 16) / 255);
  if (!channels || channels.length !== 3) throw new Error("Invalid color: " + hex);
  const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground: string, background: string) {
  const pair = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (pair[0] + 0.05) / (pair[1] + 0.05);
}

describe("PACTORA workspace visual contrast", () => {
  it("keeps small light-theme navigation text above WCAG AA contrast", () => {
    expect(visualSystem).toContain(".workspace-sidebar-label,");
    expect(visualSystem).toContain(".workspace-breadcrumb,");
    expect(visualSystem).toContain(".workspace-nav-group > h2,");
    expect(contrastRatio("#6f6d86", "#fafaff")).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps small dark-theme navigation text above WCAG AA contrast", () => {
    expect(visualSystem).toContain("html[data-theme=\"dark\"] .workspace-sidebar-label");
    expect(contrastRatio("#aaa8c2", "#202133")).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the security status label readable without changing its semantic green", () => {
    expect(visualSystem).toContain(".workspace-secure-label {");
    expect(contrastRatio("#32734f", "#f3fbf6")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#91d2ac", "#172b22")).toBeGreaterThanOrEqual(4.5);
  });

  it("uses neutral graphite surfaces and the official violet-blue brand accents", () => {
    expect(visualSystem).toContain("--workspace-accent:#4722d9;");
    expect(visualSystem).toContain("--workspace-bg:#f5f6fc;");
    expect(visualSystem).toContain("--workspace-bg:#171820;");
    expect(visualSystem).toContain("background:#f3f1ff;");
    expect(visualSystem).toContain("background:#2d2845;");
  });

  it("unifies public, authentication and finance accents with the official violet-blue identity", () => {
    expect(brandSystem).toContain("--home-accent:#4722d9;");
    expect(brandSystem).toContain("--auth-accent:#4722d9;");
    expect(brandSystem).toContain("--finance-accent:#4722d9;");
    expect(brandSystem).toContain('--pactora-violet:#4722d9');
    expect(brandSystem).toContain('--pactora-blue:#174fdc');
    expect(brandSystem).not.toMatch(/#a92730|#861e27|#c9343a/i);
    expect(accessibilitySystem).toContain("--pactora-focus-ring: #4722d9;");
    expect(accessibilitySystem).toContain("--pactora-focus-ring: #b9a6ff;");
    expect(motionSystem).toContain("--pm-accent:var(--workspace-accent,var(--pactora-indigo,#4722d9))");
  });

  it("uses the official PACTORA palette in the PDF template designer and generated table headers", () => {
    expect(pdfTemplateStudio).toContain('backgroundColor: "#4722D9"');
    expect(pdfTemplateStudio).toContain('colorPrimary: "#4722D9"');
    expect(pdfTemplateStudio).toContain('colorPrimaryBg: "#F0EDFF"');
    expect(pdfTemplateStudio).not.toMatch(/#C9343A|#FCEBED/i);
  });

  it("keeps CRM, chat, accounting, analytics, vouchers and personal finance on the official brand accent", () => {
    const moduleStyles = [chatStyles, accountingStyles, voucherStyles, analyticsStyles, personalFinanceStyles, crmStyles, stampStudioStyles, receivablesStyles, documentPresentationStyles, documentPreviewStyles].join("\n");
    expect(moduleStyles).toContain("#4722d9");
    expect(moduleStyles).not.toMatch(/#c9343a|#a92730|#b33a42|#9b8152|#6b7651|rgba\(201,\s*52,\s*58/i);
    expect(chatStyles).toContain("#f0edff");
  });

  it("keeps the public landing page on the neutral violet-blue brand palette", () => {
    expect(globalStyles).toContain("--red-dark:#4722d9;");
    expect(globalStyles).toContain("--soft-red:#f0edff;");
    expect(globalStyles).toContain("--brand-gold:#174fdc;");
    expect(globalStyles).toContain(".hero-v2 .eyebrow { color: var(--brand-red);");
    expect(globalStyles).toContain(".preview-progress span { display: block; width: 67%; height: 100%; border-radius: inherit; background: var(--brand-red); }");
    expect(homeStyles).not.toMatch(/#9e292f|#faeeee|#b99a61|#c8ad7b/i);
  });

  it("keeps the PDFium viewer aligned with neutral light and graphite dark themes", () => {
    expect(pdfEditorTheme).toContain('background: "#f5f6fc"');
    expect(pdfEditorTheme).toContain('canvas: "#eef0f6"');
    expect(pdfEditorTheme).toContain('background: "#171820"');
    expect(pdfEditorTheme).toContain('canvas: "#111218"');
    expect(pdfEditorTheme).toContain('accent: "#4722d9"');
    expect(pdfEditorTheme).not.toMatch(/#f3f1eb|#e9e7e0|#171a17|#101310|#272a26|#77796f/i);
  });

  it("uses the official blue accent in the Liquid Glass showcase", () => {
    expect(glassStyles).toContain(".showcase-tasks i { background:#174fdc; }");
    expect(glassStyles).not.toContain("#b99a61");
  });

  it("keeps navigation and search controls comfortably operable", () => {
    const mobile = { atRule: "@media (max-width: 680px)" };
    expect(cssPropertyValues(".workspace-nav-link", "min-height", mobile)).toContain("46px");
    expect(cssPropertyValues(".workspace-nav-group-toggle", "min-height", mobile)).toContain("46px");
    expect(cssPropertyValues(".workspace-nav-search-field", "min-height", mobile)).toContain("44px");
    expect(cssPropertyValues(".workspace-nav-search-field input", "height", mobile)).toContain("40px");
    expect(cssPropertyValues(".workspace-frame .workspace-nav-search-field > button", "min-block-size")).toContain("44px");
    expect(cssPropertyValues(".workspace-frame .workspace-nav-search-field > button", "min-inline-size")).toContain("44px");

    const glassMobile = { atRule: "@media (max-width: 600px)", sources: [glassStyles] };
    expect(cssPropertyValues(".workspace-sidebar", "overflow-y", glassMobile)).toContain("visible");
    expect(cssPropertyValues(".workspace-globalbar", "min-height", glassMobile)).toContain("58px");
  });

  it("only counts mobile declarations inside the requested media breakpoint", () => {
    const selector = ".workspace-test-mobile-control";
    const breakpoint = "@media (max-width: 680px)";

    expect(cssPropertyValues(selector, "min-height", {
      atRule: breakpoint,
      sources: [`${selector} { min-height: 46px; }`],
    })).toEqual([]);
    expect(cssPropertyValues(selector, "min-height", {
      atRule: breakpoint,
      sources: [`${selector} { min-height: 38px; } ${breakpoint} { ${selector} { min-height: 46px; } }`],
    })).toEqual(["46px"]);
    expect(cssPropertyValues(selector, "min-height", {
      atRule: breakpoint,
      sources: [`${selector} { min-height: 46px; }`],
    })).not.toContain("46px");
  });

});
