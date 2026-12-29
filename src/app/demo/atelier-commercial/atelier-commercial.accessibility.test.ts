import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("./atelier-commercial.module.css", import.meta.url), "utf8");

describe("Atelier commercial contrast contract", () => {
  it("keeps the history count readable on the light workspace", () => {
    expect(styles).toContain(".history .sectionTitle > span {\n  color: #404b5c;");
  });

  it("keeps the history count and remove-line action readable in dark mode", () => {
    expect(styles).toContain(":global(html[data-theme=\"dark\"]) .history .sectionTitle > span {\n  color: #c4cbd0;");
    expect(styles).toContain(":global(html[data-theme=\"dark\"]) .lineHeading button {\n  color: #d6ccff;");
  });
});
