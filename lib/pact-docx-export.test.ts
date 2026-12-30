import { describe, expect, it } from "vitest";
import { exportPactPackageToDocx } from "@/lib/pact-docx-export";
import type { PactPackage } from "@/lib/pact-package";

function fixture(elements: Array<Record<string, unknown>> = []): PactPackage {
  return {
    warnings: [],
    assets: new Map(),
    manifest: {
      format: "pactora.document",
      formatVersion: 1,
      createdAt: "2026-12-20T00:00:00.000Z",
      producer: { name: "PACTORA", version: "1.0.0" },
      document: {
        id: "fdd1b9f1-a1d2-4f1c-9b53-6a9d07c3c001",
        title: "Export de test",
        kind: "custom",
        locale: "fr-FR",
        pages: [{ id: "page-1", widthPt: 595, heightPt: 842, orientation: "portrait" }],
        elements: elements.map((element, index) => ({
          id: `element-${index + 1}`, pageId: "page-1", kind: "text",
          x: 20, y: 20 + index * 24, width: 500, height: 24,
          rotation: 0, zIndex: index, ...element,
        })),
      },
      assets: [],
    },
  };
}

describe("PACT to DOCX export", () => {
  it("creates a valid OOXML ZIP for text and table content", async () => {
    const result = await exportPactPackageToDocx(fixture([
      { text: "Facture de démonstration", fontWeight: "bold", fontSize: 18 },
      { text: "Montant total : 125 000 FCFA", fontStyle: "italic" },
      { kind: "table", rows: [["Article", "Montant"], ["Service", "125000"]] },
    ]));
    expect(result.byteLength).toBeGreaterThan(500);
    expect(result.subarray(0, 2).toString("hex")).toBe("504b");
  });

  it("keeps an empty document exportable", async () => {
    const result = await exportPactPackageToDocx(fixture());
    expect(result.subarray(0, 2).toString("hex")).toBe("504b");
  });
});
