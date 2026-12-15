import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  inspectPdfUpload,
  MAX_SIGNATURE_PDF_BYTES,
  type PdfUploadCandidate,
} from "./signature-pdf-upload";

const validBytes = new TextEncoder().encode(
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
);
const candidate = (overrides: Partial<PdfUploadCandidate> = {}): PdfUploadCandidate => ({
  fileName: "contrat.pdf",
  contentType: "application/pdf",
  bytes: validBytes,
  ...overrides,
});

describe("signature PDF upload preflight", () => {
  it("accepts a supported PDF envelope and returns its SHA-256 digest", () => {
    const inspected = inspectPdfUpload(candidate());
    expect(inspected.fileName).toBe("contrat.pdf");
    expect(inspected.mediaType).toBe("application/pdf");
    expect(inspected.pdfVersion).toBe("1.7");
    expect(inspected.byteLength).toBe(validBytes.byteLength);
    expect(inspected.sha256).toBe(createHash("sha256").update(validBytes).digest("hex"));
  });

  it("accepts supported PDF 2.0 and case-insensitive extensions", () => {
    const bytes = new TextEncoder().encode("%PDF-2.0\n%%EOF");
    expect(inspectPdfUpload(candidate({ fileName: "CONTRAT.PDF", bytes })).pdfVersion).toBe("2.0");
  });

  it("rejects a missing or non-PDF filename", () => {
    expect(() => inspectPdfUpload(candidate({ fileName: "contrat.docx" }))).toThrow(/\.pdf/);
    expect(() => inspectPdfUpload(candidate({ fileName: "   " }))).toThrow(/\.pdf/);
  });

  it("rejects path separators and control characters in filenames", () => {
    expect(() => inspectPdfUpload(candidate({ fileName: "../contrat.pdf" }))).toThrow(/safe .pdf filename/);
    expect(() => inspectPdfUpload(candidate({ fileName: "contrat" + String.fromCharCode(13, 10) + ".pdf" }))).toThrow(/safe .pdf filename/);
    expect(() => inspectPdfUpload(candidate({ fileName: `${"a".repeat(252)}.pdf` }))).toThrow(/safe .pdf filename/);
  });

  it("accepts a case-insensitive PDF media type", () => {
    expect(inspectPdfUpload(candidate({ contentType: "APPLICATION/PDF" })).mediaType)
      .toBe("application/pdf");
  });

  it("rejects a mismatched declared media type", () => {
    expect(() => inspectPdfUpload(candidate({ contentType: "image/png" }))).toThrow(/application\/pdf/);
  });

  it("rejects empty, oversized and non-PDF byte sequences", () => {
    expect(() => inspectPdfUpload(candidate({ bytes: new Uint8Array() }))).toThrow(/empty/);
    expect(() => inspectPdfUpload(candidate({
      bytes: new Uint8Array(MAX_SIGNATURE_PDF_BYTES + 1),
    }))).toThrow(/25 MiB/);
    expect(() => inspectPdfUpload(candidate({
      bytes: new TextEncoder().encode("not a pdf %%EOF"),
    }))).toThrow(/PDF header/);
  });

  it("rejects unsupported versions and a missing final EOF marker", () => {
    expect(() => inspectPdfUpload(candidate({
      bytes: new TextEncoder().encode("%PDF-3.0\n%%EOF"),
    }))).toThrow(/PDF header/);
    expect(() => inspectPdfUpload(candidate({
      bytes: new TextEncoder().encode("%PDF-1.7\n1 0 obj"),
    }))).toThrow(/EOF marker/);
  });

  it("does not accept an EOF marker followed by non-whitespace data", () => {
    expect(() => inspectPdfUpload(candidate({
      bytes: new TextEncoder().encode("%PDF-1.7\n%%EOF\n<script>"),
    }))).toThrow(/EOF marker/);
  });
});
