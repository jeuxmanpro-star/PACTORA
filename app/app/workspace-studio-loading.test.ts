import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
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

  it("defers the receipt and voucher composer until its route is opened", () => {
    const page = read("app/[organizationId]/slip-studio/page.tsx");
    const loader = read("app/[organizationId]/slip-studio/slip-studio-loader.tsx");
    expect(page).toContain("SlipStudioLoader");
    expect(page).not.toContain('from "./slip-studio"');
    expect(loader).toContain('import("./slip-studio")');
    expect(loader).toContain("ssr: false");
  });

  it("defers the .pact canvas editor while preserving server-side document checks", () => {
    const page = read("app/[organizationId]/files/[documentId]/page.tsx");
    const loader = read("app/[organizationId]/files/[documentId]/pact-document-editor-loader.tsx");
    expect(page).toContain("PactDocumentEditorLoader");
    expect(page).not.toContain('from "./pact-document-editor"');
    expect(loader).toContain('import("./pact-document-editor")');
    expect(loader).toContain("ssr: false");
  });

  it("provides an accessible loading state with the animated official mark", () => {
    const loading = read("app/workspace-studio-loading.tsx");
    const styles = read("workspace-loading.css");
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('role="status"');
    expect(loading).toContain('import { PactoraMark } from "@/app/pactora-mark"');
    expect(loading).toContain("<PactoraMark size={22} animated />");
    expect(styles).toContain(".workspace-studio-loading-brand");
  });

  it("loads OCR, PDF parsing, and Word conversion engines only when the user starts those tasks", () => {
    const pdfOcr = read("app/[organizationId]/pdf-tools/ocr/pdf-ocr-tool.tsx");
    const imageReader = read("app/[organizationId]/image-text-reader/image-text-reader.tsx");

    expect(pdfOcr).toContain('await import("tesseract.js")');
    expect(pdfOcr).toContain('await import("pdfjs-dist/legacy/build/pdf.mjs")');
    expect(pdfOcr).toContain('await import("docx")');
    expect(imageReader).toContain('await import("tesseract.js")');

    expect(pdfOcr).not.toContain('from "tesseract.js"');
    expect(pdfOcr).not.toContain('from "pdfjs-dist/legacy/build/pdf.mjs"');
    expect(pdfOcr).not.toContain('from "docx"');
  });

  it("keeps the advanced PDF, image, and workflow editors behind client-only chunks", () => {
    const pdfEditor = read("app/[organizationId]/pdf-tools/editor/pdf-editor-tool.tsx");
    const imageStudio = read("app/[organizationId]/image-studio/image-studio.tsx");
    const workflowLoader = read("app/[organizationId]/automations/[workflowId]/workflow-editor-loader.tsx");

    expect(pdfEditor).toContain('dynamic(');
    expect(pdfEditor).toContain('import("@embedpdf/viewer-react")');
    expect(pdfEditor).toContain("ssr: false");
    expect(pdfEditor).not.toContain('from "@embedpdf/viewer-react"');

    expect(imageStudio).toContain('dynamic(');
    expect(imageStudio).toContain('import("@ascentsparksoftware/react-image-editor")');
    expect(imageStudio).toContain("ssr: false");

    expect(workflowLoader).toContain('dynamic(');
    expect(workflowLoader).toContain('import("./workflow-editor-canvas")');
    expect(workflowLoader).toContain("ssr: false");
  });
});
