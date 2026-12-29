export type CrmPipelineOpportunity = {
  amount_minor: string | number | bigint;
  currency_code: string;
  probability: number;
  stage: string;
};

function sumByCurrency(
  opportunities: CrmPipelineOpportunity[],
  amountFor: (item: CrmPipelineOpportunity) => bigint,
): { currency: string; amount: bigint }[] {
  const totals = new Map<string, bigint>();
  for (const item of opportunities) {
    if (!/^[A-Z]{3}$/.test(item.currency_code)) continue;
    totals.set(item.currency_code, (totals.get(item.currency_code) ?? 0n) + amountFor(item));
  }
  return [...totals.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, amount]) => ({ currency, amount }));
}

export function calculateCrmPipelineTotals(opportunities: CrmPipelineOpportunity[]) {
  const active = opportunities.filter((item) => item.stage !== "won" && item.stage !== "lost");
  const wonDeals = opportunities.filter((item) => item.stage === "won");

  // Aggregate weighted numerators before dividing, preserving the previous exact
  // integer rounding behavior independently for every currency.
  const weightedNumerators = sumByCurrency(
    active,
    (item) => BigInt(String(item.amount_minor)) * BigInt(item.probability),
  );
  const weightedByCurrency = weightedNumerators.map(({ currency, amount }) => ({
    currency,
    amount: amount / 100n,
  }));

  return {
    activeCount: active.length,
    weightedByCurrency,
    wonByCurrency: sumByCurrency(wonDeals, (item) => BigInt(String(item.amount_minor))),
    wonCount: wonDeals.length,
  };
}

export function sumCrmStageAmountsByCurrency(
  opportunities: CrmPipelineOpportunity[],
): { currency: string; amount: bigint }[] {
  return sumByCurrency(opportunities, (item) => BigInt(String(item.amount_minor)));
}

const POSTGRES_BIGINT_MAX = 9_223_372_036_854_775_807n;

export function isValidCrmAmountMinor(value: string): boolean {
  if (!/^[0-9]+$/.test(value)) return false;
  try {
    return BigInt(value) <= POSTGRES_BIGINT_MAX;
  } catch {
    return false;
  }
}
