import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const ocr = source("./app/[organizationId]/pdf-tools/ocr/pdf-ocr-tool.tsx");
const pdfEditor = source("./app/[organizationId]/pdf-tools/editor/pdf-editor-tool.tsx");
const imageStudio = source("./app/[organizationId]/image-studio/image-studio.tsx");
const backgroundRemoval = source("./app/[organizationId]/background-removal/background-removal-studio.tsx");
const templateStudio = source("./app/[organizationId]/template-studio/pdf-template-studio.tsx");
const templateLoader = source("./app/[organizationId]/template-studio/pdf-template-studio-loader.tsx");
const wordLoader = source("./app/[organizationId]/word-studio/word-studio-loader.tsx");

describe("heavy browser capabilities stay lazy-loaded", () => {
  it("loads OCR, PDF parsing and DOCX generation only when the user starts an operation", () => {
    expect(ocr).toContain('await import("tesseract.js")');
    expect(ocr).toContain('await import("pdfjs-dist/legacy/build/pdf.mjs")');
    expect(ocr).toContain('await import("docx")');
    expect(ocr).not.toContain('from "tesseract.js"');
    expect(ocr).not.toContain('from "pdfjs-dist');
    expect(ocr).not.toContain('from "docx"');
  });

  it("keeps the interactive PDF viewer behind a route-level dynamic boundary", () => {
    expect(pdfEditor).toContain('() => import("@embedpdf/viewer-react")');
    expect(pdfEditor).toContain('ssr: false');
  });

  it("loads the image editor and background-removal model on demand", () => {
    expect(imageStudio).toContain('() => import("@ascentsparksoftware/react-image-editor")');
    expect(imageStudio).toContain('await import("@bg0/browser")');
    expect(backgroundRemoval).toContain('await import("@bg0/browser")');
    expect(imageStudio).not.toContain('from "@bg0/browser"');
    expect(backgroundRemoval).not.toContain('from "@bg0/browser"');
  });

  it("keeps PDF template and Word studio editors behind dynamic route loaders", () => {
    expect(templateLoader).toContain('() => import("./pdf-template-studio")');
    expect(templateStudio).toContain('import("@pdfme/ui")');
    expect(templateStudio).toContain('import("@pdfme/generator")');
    expect(wordLoader).toContain('() => import("./word-studio")');
  });
});
