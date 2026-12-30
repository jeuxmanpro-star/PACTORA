import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const visual = readFileSync(new URL("./workspace-visual-refresh.css", import.meta.url), "utf8");
const shell = readFileSync(new URL("./app/workspace-shell.tsx", import.meta.url), "utf8");
const navigation = readFileSync(new URL("./app/workspace-navigation.tsx", import.meta.url), "utf8");

describe("PACTORA mobile workspace chrome", () => {
  it("reflows the global bar instead of forcing the breadcrumb and actions onto one row", () => {
    expect(visual).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(visual).toContain("flex-wrap: wrap");
    expect(visual).toContain("overflow-wrap: anywhere");
    expect(visual).toContain("max-width: min(46vw, 180px)");
  });

  it("contains the expanded module navigation in a touch-scrollable region", () => {
    expect(shell).toContain('className="workspace-nav-disclosure"');
    expect(navigation).toContain('className="workspace-navigation"');
    expect(visual).toContain("max-height: min(44svh, 340px)");
    expect(visual).toContain("overscroll-behavior: contain");
    expect(visual).toContain("-webkit-overflow-scrolling: touch");
  });

  it("adds tighter horizontal spacing on very narrow devices", () => {
    expect(visual).toContain("@media (max-width: 380px)");
    expect(visual).toContain("padding-inline: 12px");
  });
});
