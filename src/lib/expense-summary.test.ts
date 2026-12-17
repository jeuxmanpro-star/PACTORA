import { describe, expect, it } from "vitest";
import { summarizeExpenseRegister, summarizeExpenseRegisterByCurrency } from "./expense-summary";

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
      creditedMinor: 0n,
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
      creditedMinor: 0n,
      outstandingMinor: 0n,
    });
  });
});


describe("multi-currency expense register summary", () => {
  it("never adds monetary minor units across different currencies", () => {
    const result = summarizeExpenseRegisterByCurrency([
      { status: "approved", currency: "XOF", total_minor: "15000" },
      { status: "partially_paid", currency: "EUR", total_minor: "12500" },
      { status: "void", currency: "XOF", total_minor: "5000" },
    ], [
      { currency: "XOF", amount_minor: "5000" },
      { currency: "EUR", amount_minor: "2500" },
    ]);
    expect(result).toEqual([
      { currency: "EUR", recordedMinor: 12500n, committedMinor: 12500n, paidCashMinor: 2500n, creditedMinor: 0n, outstandingMinor: 10000n },
      { currency: "XOF", recordedMinor: 15000n, committedMinor: 15000n, paidCashMinor: 5000n, creditedMinor: 0n, outstandingMinor: 10000n },
    ]);
  });
});


describe("supplier credit allocations in expense summaries", () => {
  it("subtracts supplier credits from the payable without inflating cash paid", () => {
    const result = summarizeExpenseRegisterByCurrency(
      [{ status: "partially_paid", currency: "XOF", total_minor: "15000" }],
      [{ currency: "XOF", amount_minor: "5000" }],
      [{ currency: "XOF", amount_minor: "3000" }],
    );
    expect(result).toEqual([{
      currency: "XOF", recordedMinor: 15000n, committedMinor: 15000n,
      paidCashMinor: 5000n, creditedMinor: 3000n, outstandingMinor: 7000n,
    }]);
  });
});
