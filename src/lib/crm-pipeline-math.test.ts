import { describe, expect, it } from "vitest";
import { calculateCrmPipelineTotals, sumCrmStageAmountsByCurrency } from "./crm-pipeline-math";

const deals = [
  { amount_minor: "100000", currency_code: "XOF", probability: 50, stage: "proposal" },
  { amount_minor: "500000", currency_code: "EUR", probability: 80, stage: "negotiation" },
  { amount_minor: "80000", currency_code: "XOF", probability: 100, stage: "won" },
  { amount_minor: "400000", currency_code: "EUR", probability: 100, stage: "won" },
  { amount_minor: "25000", currency_code: "USD", probability: 20, stage: "lost" },
];

describe("CRM pipeline currency boundaries", () => {
  it("keeps weighted and won amounts in the organization's primary currency", () => {
    expect(calculateCrmPipelineTotals(deals, "XOF")).toEqual({
      activeCount: 2,
      weighted: 50000n,
      won: 80000n,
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
});
