import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const layoutPath = fileURLToPath(new URL("./layout.tsx", import.meta.url));
const layoutSource = readFileSync(layoutPath, "utf8");

describe("workspace global stylesheet entrypoint", () => {
  it("resolves every workspace stylesheet imported by the App Router layout", () => {
    const imports = [...layoutSource.matchAll(/^import\\s+["'](\\.\\.\\/[^"']+\\.css)["'];?$/gm)]
      .map((match) => match[1]);

    expect(imports).toEqual([
      "../workspace-experience.css",
      "../workspace-visual-refresh.css",
      "../workspace-dashboard-finish.css",
    ]);

    for (const stylesheet of imports) {
      expect(
        existsSync(resolve(dirname(layoutPath), stylesheet)),
        `Missing workspace stylesheet: ${stylesheet}`,
      ).toBe(true);
    }
  });

  it("keeps the workspace style layers in their intended cascade order", () => {
    const shared = layoutSource.indexOf("../workspace-experience.css");
    const visual = layoutSource.indexOf("../workspace-visual-refresh.css");
    const dashboard = layoutSource.indexOf("../workspace-dashboard-finish.css");

    expect(shared).toBeGreaterThan(-1);
    expect(visual).toBeGreaterThan(shared);
    expect(dashboard).toBeGreaterThan(visual);
  });
});
