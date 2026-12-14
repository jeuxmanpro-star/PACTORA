import { describe, expect, it } from "vitest";
import { summarizeExpenseRegister } from "./expense-summary";

describe("expense register summary", () => {
  it("separates recorded amounts, approved commitments and cash paid", () => {
    const result = summarizeExpenseRegister([
      { status: "draft", total_minor: 5000 },
      { status: "approved", total_minor: 20000 },
      { status: "partially_paid", total_minor: 15000 },
      { status: "paid", total_minor: 10000 },
      { status: "void", total_minor: 9000 },
    ], [
      { amount_minor: 4000 },
      { amount_minor: 10000 },
      { amount_minor: 10000 },
    ]);

    expect(result).toEqual({
      recordedMinor: 50000n,
      committedMinor: 45000n,
      paidCashMinor: 24000n,
      outstandingMinor: 21000n,
    });
  });

  it("excludes void expenses and preserves bigint precision", () => {
    const result = summarizeExpenseRegister([
      { status: "void", total_minor: "9007199254740993" },
      { status: "approved", total_minor: "9007199254740993" },
    ], [{ amount_minor: "1" }]);

    expect(result.recordedMinor).toBe(9007199254740993n);
    expect(result.committedMinor).toBe(9007199254740993n);
    expect(result.paidCashMinor).toBe(1n);
    expect(result.outstandingMinor).toBe(9007199254740992n);
  });

  it("returns zero totals for an empty register", () => {
    expect(summarizeExpenseRegister([], [])).toEqual({
      recordedMinor: 0n,
      committedMinor: 0n,
      paidCashMinor: 0n,
      outstandingMinor: 0n,
    });
  });
});
