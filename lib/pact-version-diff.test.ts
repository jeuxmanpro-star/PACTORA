import { describe, expect, it } from "vitest";
import { comparePactManifests } from "./pact-version-diff";
import type { PactManifest } from "./pact-package";

const manifest = (): PactManifest => ({
  format: "pactora.document",
  formatVersion: 1,
  createdAt: "2026-12-24T12:00:00.000Z",
  producer: { name: "PACTORA", version: "1.0.0" },
  document: {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Contrat",
    kind: "custom",
    locale: "fr-BF",
    pages: [{ id: "page-1", widthPt: 595, heightPt: 842, orientation: "portrait" }],
    elements: [
      { id: "title", pageId: "page-1", kind: "text", text: "Version A", x: 20, y: 20, width: 200, height: 40, rotation: 0, zIndex: 1, fontSize: 18 },
      { id: "box", pageId: "page-1", kind: "shape", shape: "rectangle", x: 20, y: 90, width: 100, height: 60, rotation: 0, zIndex: 2 },
    ],
  },
  assets: [],
});

describe("PACT semantic version comparison", () => {
  it("returns an empty diff for equivalent manifests without mutating them", () => {
    const before = manifest();
    const after = structuredClone(before);
    const snapshot = JSON.stringify([before, after]);
    const result = comparePactManifests(before, after);
    expect(result.summary).toEqual({ pagesAdded: 0, pagesRemoved: 0, pagesModified: 0, elementsAdded: 0, elementsRemoved: 0, elementsModified: 0 });
    expect(result.elements).toEqual([]);
    expect(JSON.stringify([before, after])).toBe(snapshot);
  });

  it("detects content, layout and style changes independently", () => {
    const before = manifest();
    const after = structuredClone(before);
    after.document.elements[0].text = "Version B";
    after.document.elements[0].x = 48;
    after.document.elements[0].fontSize = 22;
    const result = comparePactManifests(before, after);
    expect(result.elements[0].fields).toEqual(["fontSize", "text", "x"]);
    expect(result.elements[0].category).toBe("content");
    expect(result.summary.elementsModified).toBe(1);
  });

  it("detects added and removed pages and elements", () => {
    const before = manifest();
    const after = structuredClone(before);
    after.document.pages.push({ id: "page-2", widthPt: 595, heightPt: 842, orientation: "portrait" });
    after.document.elements = after.document.elements.filter((element) => element.id !== "box");
    after.document.elements.push({ id: "new", pageId: "page-2", kind: "text", text: "Ajout", x: 10, y: 10, width: 100, height: 30, rotation: 0, zIndex: 1 });
    const result = comparePactManifests(before, after);
    expect(result.summary).toEqual({ pagesAdded: 1, pagesRemoved: 0, pagesModified: 0, elementsAdded: 1, elementsRemoved: 1, elementsModified: 0 });
  });

  it("reports title and page geometry changes", () => {
    const before = manifest();
    const after = structuredClone(before);
    after.document.title = "Contrat révisé";
    after.document.pages[0].heightPt = 900;
    const result = comparePactManifests(before, after);
    expect(result.title).toEqual({ before: "Contrat", after: "Contrat révisé" });
    expect(result.pages[0]).toEqual({ pageId: "page-1", type: "modified", fields: ["heightPt"] });
  });

  it("compares object properties independent of key insertion order", () => {
    const before = manifest();
    const after = structuredClone(before);
    after.document.elements[0] = Object.fromEntries(Object.entries(after.document.elements[0]).reverse()) as typeof after.document.elements[number];
    expect(comparePactManifests(before, after).elements).toEqual([]);
  });
});
