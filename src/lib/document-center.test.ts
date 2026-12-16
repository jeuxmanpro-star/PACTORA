import { describe, expect, it } from "vitest";
import {
  buildDocumentCenterHref,
  documentCenterPageCount,
  parseDocumentCenterFilters,
} from "./document-center";

describe("parseDocumentCenterFilters", () => {
  it("normalizes repeated query parameters and trims the search phrase", () => {
    expect(parseDocumentCenterFilters({ q: ["  facture fournisseur  ", "ignored"] }).query).toBe("facture fournisseur");
  });

  it("removes wildcard characters and caps search input length", () => {
    const result = parseDocumentCenterFilters({ q: "%fact_ure".padEnd(140, "x") });
    expect(result.query).toBe("facture" + "x".repeat(93));
    expect(result.query).toHaveLength(100);
  });

  it("falls back to safe defaults for unknown filters", () => {
    expect(parseDocumentCenterFilters({ status: "deleted", type: "unknown", sort: "random", page: "-2" })).toEqual({
      query: "", status: "all", documentType: "all", sort: "recent", page: 1,
    });
  });

  it("accepts only supported lifecycle states, document types and sort modes", () => {
    expect(parseDocumentCenterFilters({ status: "archived", type: "contract", sort: "title", page: "3" })).toEqual({
      query: "", status: "archived", documentType: "contract", sort: "title", page: 3,
    });
  });

  it("caps page numbers to avoid unbounded offsets", () => {
    expect(parseDocumentCenterFilters({ page: "999999999" }).page).toBe(10_000);
  });
});

describe("buildDocumentCenterHref", () => {
  it("preserves active filters when moving between pages", () => {
    expect(buildDocumentCenterHref("org-id", {
      query: "invoice", status: "archived", documentType: "contract", sort: "title", page: 1,
    }, 2)).toBe("/app/org-id/files?q=invoice&status=archived&type=contract&sort=title&page=2");
  });

  it("omits default filters and the first page", () => {
    expect(buildDocumentCenterHref("org-id", {
      query: "", status: "all", documentType: "all", sort: "recent", page: 1,
    }, 1)).toBe("/app/org-id/files");
  });
});

describe("documentCenterPageCount", () => {
  it("returns at least one page and rounds partial pages up", () => {
    expect(documentCenterPageCount(0)).toBe(1);
    expect(documentCenterPageCount(20)).toBe(1);
    expect(documentCenterPageCount(21)).toBe(2);
    expect(documentCenterPageCount(-12)).toBe(1);
  });
});
