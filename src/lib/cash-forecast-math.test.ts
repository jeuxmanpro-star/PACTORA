import { describe, expect, it } from "vitest";
import {
  applyForecastFactor,
  buildCashForecastBuckets,
  buildCashForecastSankey,
  ratioPercent,
} from "./cash-forecast-math";

describe("cash forecast integer arithmetic", () => {
  it("preserves amounts above Number.MAX_SAFE_INTEGER", () => {
    expect(applyForecastFactor("9007199254740993", 100)).toBe(9007199254740993n);
    expect(applyForecastFactor("9007199254740993", 50)).toBe(4503599627370497n);
  });

  it("rounds percentage scenarios in minor units without floating point", () => {
    expect(applyForecastFactor("1", 50)).toBe(1n);
    expect(applyForecastFactor("2", 50)).toBe(1n);
    expect(applyForecastFactor("3", 50)).toBe(2n);
    expect(applyForecastFactor("10001", 125)).toBe(12501n);
  });

  it("calculates bounded chart ratios from arbitrarily large values", () => {
    expect(ratioPercent(9007199254740993n, 0n, 9007199254740993n)).toBe(100);
    expect(ratioPercent(4503599627370496n, 0n, 9007199254740992n)).toBe(50);
    expect(ratioPercent(-1n, 0n, 10n)).toBe(0);
    expect(ratioPercent(11n, 0n, 10n)).toBe(100);
    expect(ratioPercent(10n, 10n, 10n)).toBe(0);
  });

  it("keeps the ledger opening balance exact across projected weeks", () => {
    const buckets = buildCashForecastBuckets({
      items: [
        { dueDate: "2026-12-26", amountMinor: "9007199254740993", direction: "in" },
        { dueDate: "2027-01-02", amountMinor: "9007199254740993", direction: "out" },
      ],
      startingBalance: "9007199254740993",
      today: "2026-12-26",
      horizonWeeks: 4,
      view: "weekly",
      inflowFactor: 100,
      outflowFactor: 100,
      incomingDelayDays: 0,
    });

    expect(buckets).toHaveLength(4);
    expect(buckets[0].inflow).toBe(9007199254740993n);
    expect(buckets[0].balance).toBe(18014398509481986n);
    expect(buckets[1].outflow).toBe(9007199254740993n);
    expect(buckets[1].balance).toBe(9007199254740993n);
  });

  it("moves only expected receipts when a simulated client delay is applied", () => {
    const buckets = buildCashForecastBuckets({
      items: [
        { dueDate: "2026-12-26", amountMinor: "125", direction: "in" },
        { dueDate: "2026-12-26", amountMinor: "50", direction: "out" },
      ],
      startingBalance: "1000",
      today: "2026-12-26",
      horizonWeeks: 4,
      view: "weekly",
      inflowFactor: 100,
      outflowFactor: 100,
      incomingDelayDays: 7,
    });

    expect(buckets[0].inflow).toBe(0n);
    expect(buckets[0].outflow).toBe(50n);
    expect(buckets[0].balance).toBe(950n);
    expect(buckets[1].inflow).toBe(125n);
    expect(buckets[1].balance).toBe(1075n);
  });

  it("rejects malformed dates and non-positive transaction amounts", () => {
    expect(() => buildCashForecastBuckets({
      items: [{ dueDate: "2026-02-30", amountMinor: "10", direction: "in" }],
      startingBalance: "0",
      today: "2026-12-26",
      horizonWeeks: 4,
      view: "weekly",
      inflowFactor: 100,
      outflowFactor: 100,
      incomingDelayDays: 0,
    })).toThrow("Date de prévision invalide.");

    expect(() => applyForecastFactor("0", 100)).toThrow("Montant ou coefficient de prévision invalide.");
  });
  it("builds a balanced Sankey with exact minor-unit amounts", () => {
    const sankey = buildCashForecastSankey("1000", [
      { inflow: 500n, outflow: 400n, balance: 1100n },
    ]);
    expect(sankey?.links.map((link) => link.amount)).toEqual([1000n, 500n, 400n, 1100n]);
    expect(sankey?.nodes.map((node) => node.id)).toEqual(["opening", "inflows", "available", "outflows", "closing"]);
    expect(sankey?.links.every((link) => link.value > 0 && link.value <= 1_000_000)).toBe(true);
  });

  it("does not render a misleading Sankey for negative or unbalanced cash positions", () => {
    expect(buildCashForecastSankey("-100", [
      { inflow: 200n, outflow: 50n, balance: 50n },
    ])).toBeNull();
    expect(buildCashForecastSankey("1000", [
      { inflow: 100n, outflow: 50n, balance: 999n },
    ])).toBeNull();
    expect(buildCashForecastSankey("0", [
      { inflow: 0n, outflow: 0n, balance: 0n },
    ])).toBeNull();
  });

  it("keeps Sankey drawing ratios bounded for very large balances", () => {
    const sankey = buildCashForecastSankey("9007199254740993", [
      { inflow: 1000n, outflow: 500n, balance: 9007199254741493n },
    ]);
    expect(sankey).not.toBeNull();
    expect(sankey?.links.every((link) => Number.isSafeInteger(link.value))).toBe(true);
  });

  it("ignores undated obligations while preserving dated cash flows", () => {
    const buckets = buildCashForecastBuckets({
      items: [
        { dueDate: "", amountMinor: "500", direction: "in" },
        { dueDate: "2026-12-27", amountMinor: "125", direction: "in" },
        { dueDate: "", amountMinor: "250", direction: "out" },
      ],
      startingBalance: "1000",
      today: "2026-12-27",
      horizonWeeks: 4,
      view: "weekly",
      inflowFactor: 100,
      outflowFactor: 100,
      incomingDelayDays: 0,
    });

    expect(buckets[0].inflow).toBe(125n);
    expect(buckets[0].outflow).toBe(0n);
    expect(buckets[0].balance).toBe(1125n);
  });

});