import { describe, expect, it } from "vitest";
import { calculateCrmPipelineTotals, isValidCrmAmountMinor, sumCrmStageAmountsByCurrency } from "./crm-pipeline-math";

const deals = [
  { amount_minor: "100000", currency_code: "XOF", probability: 50, stage: "proposal" },
  { amount_minor: "500000", currency_code: "EUR", probability: 80, stage: "negotiation" },
  { amount_minor: "80000", currency_code: "XOF", probability: 100, stage: "won" },
  { amount_minor: "400000", currency_code: "EUR", probability: 100, stage: "won" },
  { amount_minor: "25000", currency_code: "USD", probability: 20, stage: "lost" },
];

describe("CRM pipeline currency boundaries", () => {
  it("reports weighted pipeline and won revenue independently for every currency", () => {
    expect(calculateCrmPipelineTotals(deals)).toEqual({
      activeCount: 2,
      weightedByCurrency: [
        { currency: "EUR", amount: 400000n },
        { currency: "XOF", amount: 50000n },
      ],
      wonByCurrency: [
        { currency: "EUR", amount: 400000n },
        { currency: "XOF", amount: 80000n },
      ],
      wonCount: 2,
    });
  });

  it("shows each stage total as a separate currency amount", () => {
    expect(sumCrmStageAmountsByCurrency(deals.filter((deal) => deal.stage === "won"))).toEqual([
      { currency: "EUR", amount: 400000n },
      { currency: "XOF", amount: 80000n },
    ]);
  });

  it("preserves exact integer minor units above JavaScript's safe integer range", () => {
    const amount = "900719925474099312345";
    expect(sumCrmStageAmountsByCurrency([
      { amount_minor: amount, currency_code: "XOF", probability: 100, stage: "proposal" },
    ])).toEqual([{ currency: "XOF", amount: 900719925474099312345n }]);
  });

  it("does not combine currencies when weighted values are fractional minor units", () => {
    expect(calculateCrmPipelineTotals([
      { amount_minor: "1", currency_code: "EUR", probability: 50, stage: "lead" },
      { amount_minor: "1", currency_code: "XOF", probability: 50, stage: "lead" },
    ]).weightedByCurrency).toEqual([
      { currency: "EUR", amount: 0n },
      { currency: "XOF", amount: 0n },
    ]);
  });
});

describe("CRM amount input validation", () => {
  it("accepts exact integer minor units above Number.MAX_SAFE_INTEGER when PostgreSQL bigint can store them", () => {
    expect(isValidCrmAmountMinor("9007199254740993123")).toBe(true);
  });

  it("rejects decimals, negatives, empty input and PostgreSQL bigint overflow", () => {
    expect(isValidCrmAmountMinor("1.5")).toBe(false);
    expect(isValidCrmAmountMinor("-1")).toBe(false);
    expect(isValidCrmAmountMinor("")).toBe(false);
    expect(isValidCrmAmountMinor("9223372036854775808")).toBe(false);
  });
});
