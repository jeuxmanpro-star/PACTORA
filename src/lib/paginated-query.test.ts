import { describe, expect, it } from "vitest";
import { readAllPages, readAllPagesByIds } from "./paginated-query";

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

describe("readAllPagesByIds", () => {
  it("splits identifier filters into bounded batches and paginates each batch", async () => {
    const ids = Array.from({ length: 205 }, (_, index) => `id-${index}`);
    const calls: Array<{ ids: string[]; from: number; to: number }> = [];
    const result = await readAllPagesByIds(ids, async (batch, from, to) => {
      calls.push({ ids: batch, from, to });
      const source = batch.map((id) => id);
      return { data: source.slice(from, to + 1), error: null };
    }, { pageSize: 100, maxRows: 1_000, idBatchSize: 100 });
    expect(result.error).toBeNull();
    expect(result.truncated).toBe(false);
    expect(result.data).toHaveLength(205);
    expect([...new Set(calls.map((call) => call.ids[0]))]).toEqual(["id-0", "id-100", "id-200"]);
  });

  it("fails closed when the combined batches exceed the global row cap", async () => {
    const result = await readAllPagesByIds(["a", "b"], async (ids, from, to) => ({
      data: Array.from({ length: to - from + 1 }, (_, index) => `${ids[0]}-${from + index}`),
      error: null,
    }), { pageSize: 100, maxRows: 100, idBatchSize: 1 });
    expect(result.data).toEqual([]);
    expect(result.truncated).toBe(true);
  });
});
