import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("./workspace-module-rail.module.css", import.meta.url), "utf8");

describe("workspace module rail visual consistency", () => {
  it("uses the workspace accent for the active item without a competing fixed blue tint", () => {
    expect(styles).toContain("background: color-mix(in srgb, var(--workspace-accent");
    expect(styles).not.toContain("#0550e8");
  });

  it("keeps the rail responsive at tablet and narrow-phone widths", () => {
    expect(styles).toContain("@media (max-width: 900px)");
    expect(styles).toContain("@media (max-width: 560px)");
    expect(styles).toContain("@media (max-width: 400px)");
  });

  it("preserves reduced-motion and high-contrast focus treatments", () => {
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain("@media (forced-colors: active)");
    expect(styles).toContain(":focus-visible");
  });
});
