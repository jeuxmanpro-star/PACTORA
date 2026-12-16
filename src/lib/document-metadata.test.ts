import { describe, expect, it } from "vitest";
import { documentFolderSchema, documentMatchesSearch, documentReferenceSchema, documentTagsSchema, parseDocumentTags } from "./document-metadata";

describe("document metadata", () => {
  it("normalizes empty folder and reference values to null", () => {
    expect(documentFolderSchema.parse("   ")).toBeNull();
    expect(documentReferenceSchema.parse("  ")).toBeNull();
  });

  it("deduplicates tags case-insensitively while preserving first spelling", () => {
    expect(parseDocumentTags("Urgent, client, urgent, Contrat")).toEqual(["Urgent", "client", "Contrat"]);
  });

  it("rejects excessive, empty, or oversized tags", () => {
    expect(() => documentTagsSchema.parse(Array.from({ length: 13 }, (_, index) => `tag-${index}`))).toThrow();
    expect(() => documentTagsSchema.parse([""])).toThrow();
    expect(() => documentTagsSchema.parse(["x".repeat(33)])).toThrow();
  });

  it("matches search across title, type, folder, reference and tags", () => {
    const document = {
      title: "Contrat de prestation",
      documentType: "contract",
      folderName: "Clients",
      referenceCode: "CTR-2026-014",
      tags: ["urgent", "signature"],
    };
    expect(documentMatchesSearch(document, "CTR-2026")).toBe(true);
    expect(documentMatchesSearch(document, "signature")).toBe(true);
    expect(documentMatchesSearch(document, "prestation")).toBe(true);
    expect(documentMatchesSearch(document, "facture")).toBe(false);
  });
});
