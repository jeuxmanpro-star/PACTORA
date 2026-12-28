import { describe, expect, it, vi } from "vitest";
import { fetchAllPages } from "./paginated-query";

describe("fetchAllPages", () => {
  it("collects every page using inclusive, non-overlapping ranges", async () => {
    const fetchPage = vi.fn(async (from: number, to: number) => ({
      data: Array.from({ length: Math.max(0, Math.min(3, 7 - from)) }, (_, index) => from + index).filter(value => value <= to),
      error: null,
    }));
    const result = await fetchAllPages(fetchPage, 3, 4);
    expect(result).toEqual({ data: [0, 1, 2, 3, 4, 5, 6], error: null });
    expect(fetchPage.mock.calls).toEqual([[0, 2], [3, 5], [6, 8]]);
  });
  it("returns an empty collection when the first page is empty", async () => {
    const result = await fetchAllPages(async () => ({ data: [], error: null }), 10, 2);
    expect(result).toEqual({ data: [], error: null });
  });
  it("propagates query errors without exposing partial results", async () => {
    const failure = new Error("database unavailable");
    const result = await fetchAllPages(async () => ({ data: [1], error: failure }), 2, 2);
    expect(result).toEqual({ data: null, error: failure });
  });
  it("fails explicitly when the safety page limit is reached", async () => {
    const result = await fetchAllPages(async () => ({ data: [1, 2], error: null }), 2, 1);
    expect(result.data).toBeNull();
    expect(result.error).toBeInstanceOf(Error);
  });
  it("rejects invalid pagination settings", async () => {
    await expect(fetchAllPages(async () => ({ data: [], error: null }), 0, 1)).rejects.toThrow(RangeError);
  });
});
