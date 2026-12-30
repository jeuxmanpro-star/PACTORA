import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const experience = readFileSync(new URL("./workspace-experience.css", import.meta.url), "utf8");
const navigation = readFileSync(new URL("./app/workspace-navigation.tsx", import.meta.url), "utf8");

describe("PACTORA shared workspace experience", () => {
  it("keeps data tables readable and scannable across modules", () => {
    expect(experience).toContain(".workspace-content :where(table)");
    expect(experience).toContain("font-variant-numeric: tabular-nums");
    expect(experience).toContain("tbody tr:hover");
  });

  it("provides responsive, mobile-friendly form controls", () => {
    expect(experience).toContain("@media (max-width: 680px)");
    expect(experience).toContain("font-size: max(16px, 1em)");
    expect(experience).toContain("touch-action: manipulation");
  });

  it("respects dark theme and reduced-motion preferences", () => {
    expect(experience).toContain('html[data-theme="dark"]');
    expect(experience).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("preserves clear error and helper-text states", () => {
    expect(experience).toContain(".auth-error");
    expect(experience).toContain(".team-governance-note, .pulse-method-note");
  });

  it("keeps dense financial registers scrollable without collapsing columns", () => {
    expect(experience).toContain(".budget-table-wrap, .expense-table-wrap, .accounting-table-wrap");
    expect(experience).toContain("overscroll-behavior-inline: contain");
    expect(experience).toContain("position: sticky");
    expect(experience).toContain("min-width: 640px");
  });

  it("makes module discovery keyboard-accessible and announces live results", () => {
    expect(navigation).toContain("<label className=\"sr-only\" htmlFor={searchInputId}>Rechercher un module dans la navigation</label>");
    expect(navigation).toContain('aria-keyshortcuts="/"');
    expect(navigation).toContain('event.key !== "/"');
    expect(navigation).toContain('event.key !== "Escape"');
    expect(navigation).toContain('role="status"');
    expect(navigation).toContain('aria-current={active === item.key ? "page" : undefined}');
  });

});
