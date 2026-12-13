import { describe, expect, it } from "vitest";
import {
  MAX_DOCUMENT_BYTES,
  buildDocumentStoragePath,
  documentFilenameSchema,
  documentTitleSchema,
  documentUploadMetadataSchema,
} from "./document";

const ids = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  documentId: "22222222-2222-4222-8222-222222222222",
  versionId: "33333333-3333-4333-8333-333333333333",
};

describe("documentTitleSchema", () => {
  it("trims a valid title", () => {
    expect(documentTitleSchema.parse("  Facture client  ")).toBe("Facture client");
  });

  it("rejects empty and oversized titles", () => {
    expect(documentTitleSchema.safeParse("   ").success).toBe(false);
    expect(documentTitleSchema.safeParse("x".repeat(201)).success).toBe(false);
  });
});

describe("documentFilenameSchema", () => {
  it("accepts a plain filename", () => {
    expect(documentFilenameSchema.parse("facture-2026.pdf")).toBe("facture-2026.pdf");
  });

  it("rejects path separators and control characters", () => {
    for (const filename of ["../secret.pdf", "folder/file.pdf", "folder\\file.pdf", "bad\nname.pdf"]) {
      expect(documentFilenameSchema.safeParse(filename).success).toBe(false);
    }
  });
});

describe("documentUploadMetadataSchema", () => {
  it("accepts an allowed PDF below the configured limit", () => {
    expect(documentUploadMetadataSchema.safeParse({
      originalFilename: "contrat.pdf",
      mimeType: "application/pdf",
      byteSize: 1024,
      checksumSha256: "a".repeat(64),
    }).success).toBe(true);
  });

  it("rejects unsupported MIME types, zero bytes and oversized files", () => {
    const base = { originalFilename: "file.exe", mimeType: "application/pdf", byteSize: 10 };
    expect(documentUploadMetadataSchema.safeParse({ ...base, mimeType: "application/x-msdownload" }).success).toBe(false);
    expect(documentUploadMetadataSchema.safeParse({ ...base, byteSize: 0 }).success).toBe(false);
    expect(documentUploadMetadataSchema.safeParse({ ...base, byteSize: MAX_DOCUMENT_BYTES + 1 }).success).toBe(false);
  });
});

describe("buildDocumentStoragePath", () => {
  it("builds a tenant/document/version-scoped object key", () => {
    expect(buildDocumentStoragePath({ ...ids, filename: "scan.png" })).toBe(
      `${ids.organizationId}/${ids.documentId}/${ids.versionId}/scan.png`,
    );
  });

  it("rejects invalid identifiers and path traversal filenames", () => {
    expect(() => buildDocumentStoragePath({ ...ids, organizationId: "not-a-uuid", filename: "scan.png" })).toThrow();
    expect(() => buildDocumentStoragePath({ ...ids, filename: "../scan.png" })).toThrow();
  });
});
