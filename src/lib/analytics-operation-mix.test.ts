import { describe, expect, it } from "vitest";
import { buildAnalyticsOperationMix } from "./analytics-operation-mix";

describe("buildAnalyticsOperationMix", () => {
  it("aggregates all document and expense categories, including missing labels", () => {
    expect(buildAnalyticsOperationMix(
      [{ document_type: "invoice" }, { document_type: "invoice" }, { document_type: null }],
      [{ category: "transport" }, { category: "transport" }, { category: " " }],
    )).toEqual([
      { label: "invoice", value: 2 },
      { label: "transport", value: 2 },
      { label: "Dépenses", value: 1 },
      { label: "Documents commerciaux", value: 1 },
    ]);
  });

  it("keeps long-tail categories in an explicit aggregate instead of dropping them", () => {
    const documents = Array.from({ length: 14 }, (_, index) => ({ document_type: `type-${index}` }));
    const result = buildAnalyticsOperationMix(documents, [], 5);
    expect(result).toHaveLength(5);
    expect(result.slice(0, 4).reduce((sum, item) => sum + item.value, 0)).toBe(4);
    expect(result[4]).toEqual({ label: "Autres catégories", value: 10 });
    expect(result.reduce((sum, item) => sum + item.value, 0)).toBe(14);
  });

  it("normalizes whitespace and applies a safe minimum category limit", () => {
    expect(buildAnalyticsOperationMix(
      [{ document_type: "   invoice   issued " }, { document_type: "invoice_issued" }],
      [],
      0,
    )).toEqual([{ label: "invoice issued", value: 2 }]);
  });
});
