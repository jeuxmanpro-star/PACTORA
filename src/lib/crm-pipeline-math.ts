export type CrmPipelineOpportunity = {
  amount_minor: string | number | bigint;
  currency_code: string;
  probability: number;
  stage: string;
};

export function calculateCrmPipelineTotals(
  opportunities: CrmPipelineOpportunity[],
  primaryCurrency: string,
) {
  const active = opportunities.filter((item) => item.stage !== "won" && item.stage !== "lost");
  const weighted = active
    .filter((item) => item.currency_code === primaryCurrency)
    .reduce(
      (sum, item) => sum + BigInt(String(item.amount_minor)) * BigInt(item.probability),
      0n,
    ) / 100n;
  const wonDeals = opportunities.filter(
    (item) => item.stage === "won" && item.currency_code === primaryCurrency,
  );
  const won = wonDeals.reduce((sum, item) => sum + BigInt(String(item.amount_minor)), 0n);

  return {
    activeCount: active.length,
    weighted,
    won,
    wonCount: opportunities.filter((item) => item.stage === "won").length,
  };
}

export function sumCrmStageAmountsByCurrency(
  opportunities: CrmPipelineOpportunity[],
): { currency: string; amount: bigint }[] {
  const totals = new Map<string, bigint>();
  for (const item of opportunities) {
    if (!/^[A-Z]{3}$/.test(item.currency_code)) continue;
    totals.set(
      item.currency_code,
      (totals.get(item.currency_code) ?? 0n) + BigInt(String(item.amount_minor)),
    );
  }
  return [...totals.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, amount]) => ({ currency, amount }));
}
