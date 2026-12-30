import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("./demo/page.tsx", import.meta.url), "utf8");
const layout = readFileSync(new URL("./demo/layout.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./demo-accessibility.css", import.meta.url), "utf8");

describe("accessibilité de la démonstration publique", () => {
  it("loads the contrast correction layer and keeps every horizontal invoice table keyboard-scrollable", () => {
    expect(layout).toContain('import "@/app/demo-accessibility.css"');
    expect(page).toContain('tabIndex={0}');
    expect(page).toContain('aria-label="Tableau des factures.');
    expect(styles).toContain(".demo-table-wrap[tabindex]:focus-visible");
  });

  it("uses explicit high-contrast foregrounds for muted demo content", () => {
    expect(styles).toContain(".demo-notice { color: #4d594d; }");
    expect(styles).toContain(".demo-table-wrap th { color: #566156; }");
    expect(styles).toContain(".demo-status.paid { color: #315d32; }");
    expect(styles).toContain(".demo-status.pending { color: #70551f; }");
    expect(styles).toContain(".demo-status.late { color: #873d39; }");
  });

  it("retains visible focus in forced-colors mode", () => {
    expect(styles).toContain("@media (forced-colors: active)");
    expect(styles).toContain("outline: 2px solid Highlight");
  });
  it("uses official PACTORA accents for the public demo actions", () => {
    expect(styles).toContain(".demo-primary-button { background: #4722D9;");
    expect(styles).toContain(".demo-nav button.is-active { background: #f3f0ff; color: #4722D9; }");
    expect(styles).toContain('html[data-theme="dark"] .demo-demo-pill { background: #252d38;');
  });

});
