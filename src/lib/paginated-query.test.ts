import { describe, expect, it } from "vitest";
import { readAllPages } from "./paginated-query";

describe("readAllPages", () => {
  it("reads all ranges when each backend response is capped", async () => {
    const source = Array.from({ length: 1_237 }, (_, index) => index);
    const ranges: Array<[number, number]> = [];
    const result = await readAllPages(async (from, to) => {
      ranges.push([from, to]);
      return { data: source.slice(from, to + 1), error: null };
    }, { pageSize: 500, maxRows: 2_000 });
    expect(result).toEqual({ data: source, error: null, truncated: false });
    expect(ranges).toEqual([[0, 499], [500, 999], [1_000, 1_499]]);
  });

  it("fails closed when the hard row cap is exceeded", async () => {
    const result = await readAllPages(async (from, to) => ({
      data: Array.from({ length: to - from + 1 }, (_, index) => from + index), error: null,
    }), { pageSize: 500, maxRows: 1_000 });
    expect(result.data).toEqual([]);
    expect(result.error).toBeNull();
    expect(result.truncated).toBe(true);
  });

  it("does not return partial rows after a query error", async () => {
    const failure = new Error("database unavailable");
    const result = await readAllPages(async (from) => ({
      data: from === 0 ? [1, 2] : null, error: from === 0 ? null : failure,
    }));
    expect(result.data).toEqual([]);
    expect(result.error).toBe(failure);
    expect(result.truncated).toBe(false);
  });

  it("validates pagination bounds", async () => {
    await expect(readAllPages(async () => ({ data: [], error: null }), { pageSize: 0 })).rejects.toThrow("pageSize");
    await expect(readAllPages(async () => ({ data: [], error: null }), { pageSize: 500, maxRows: 100 })).rejects.toThrow("maxRows");
  });
});
