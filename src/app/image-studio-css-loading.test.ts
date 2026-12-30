import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const rootLayout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const imageStudioPage = readFileSync(new URL("./app/[organizationId]/image-studio/page.tsx", import.meta.url), "utf8");
describe("chargement ciblé des styles du studio image", () => {
  it("ne charge pas le CSS éditeur sur toutes les routes", () => {
    expect(rootLayout).not.toContain("image-editor-vendor.css");
  });
  it("charge les styles éditeur depuis la route qui en a besoin", () => {
    expect(imageStudioPage).toContain('import "@/app/image-editor-vendor.css";');
  });
});
