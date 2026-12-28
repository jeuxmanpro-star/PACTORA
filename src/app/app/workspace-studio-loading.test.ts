import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

describe("lazy loading of heavy workspace studios", () => {
  it("keeps the large logo editor behind a client-side dynamic boundary", () => {
    const page = read("app/[organizationId]/logo-studio/page.tsx");
    const loader = read("app/[organizationId]/logo-studio/logo-studio-loader.tsx");
    expect(page).toContain("LogoStudioLoader");
    expect(page).not.toContain('from "./logo-studio"');
    expect(loader).toContain('dynamic(');
    expect(loader).toContain('import("./logo-studio")');
    expect(loader).toContain("ssr: false");
  });

  it("defers the PDF template designer until its route is opened", () => {
    const page = read("app/[organizationId]/template-studio/page.tsx");
    const loader = read("app/[organizationId]/template-studio/pdf-template-studio-loader.tsx");
    expect(page).toContain("PdfTemplateStudioLoader");
    expect(page).not.toContain('from "./pdf-template-studio"');
    expect(loader).toContain('import("./pdf-template-studio")');
    expect(loader).toContain("ssr: false");
  });

  it("provides an accessible loading state while a studio bundle is prepared", () => {
    const loading = read("app/workspace-studio-loading.tsx");
    expect(loading).toContain("aria-busy={true}");
    expect(loading).toContain('role="status"');
  });
});
