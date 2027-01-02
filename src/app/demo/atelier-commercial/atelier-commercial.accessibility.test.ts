import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("./atelier-commercial.module.css", import.meta.url), "utf8");
const normalized = styles.replace(/\r\n/g, "\n");

describe("Atelier commercial contrast contract", () => {
  it("keeps the history count readable on the light workspace", () => {
    expect(normalized).toContain(".history .sectionTitle > span {\n  color: #404b5c;");
  });

  it("keeps the history count and remove-line action readable in dark mode", () => {
    expect(normalized).toContain(':global(html[data-theme="dark"]) .history .sectionTitle > span {\n  color: #c4cbd0;');
    expect(normalized).toContain(':global(html[data-theme="dark"]) .lineHeading button {\n  color: #d6ccff;');
  });
  it("uses the official solid brand accent and neutral dark surfaces", () => {
    expect(styles).toContain(".primary{background:#4722D9;border-color:#4722D9;color:#fff}");
    expect(styles).not.toContain("linear-gradient(112deg");
    expect(styles).not.toContain("#572bf2");
    expect(styles).not.toContain("#2d2845");
    expect(styles).not.toContain("#a24e43");
  });

});
