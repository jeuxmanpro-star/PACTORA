export type PulseAccount = { id: string; currency: string };
export type PulseBalance = { account_id: string; balance_minor: string | number | bigint };
export type PulseInvoice = {
  id: string;
  total_minor: string | number | bigint;
  currency: string;
  due_date: string | null;
};
export type PulsePayment = { sales_document_id: string; amount_minor: string | number | bigint };
export type PulseCredit = { credited_invoice_id: string | null; total_minor: string | number | bigint };
export type PulseRefund = { sales_document_id: string; amount_minor: string | number | bigint };
export type PulseOpportunity = {
  currency_code: string;
  amount_minor: string | number | bigint;
  probability: number;
};

export type WorkspacePulse = {
  accountCount: number;
  cash: bigint;
  receivables: bigint;
  overdue: bigint;
  pipeline: bigint;
  opportunityCount: number;
  score: number | null;
  scoreBreakdown: { cash: { score: number; max: 40 }; receivables: { score: number; max: 35 }; pipeline: { score: number; max: 25 } };
  band: "À configurer" | "Stable" | "À surveiller" | "Vigilance";
};

function sumByKey<T>(
  rows: readonly T[],
  keyOf: (row: T) => string | null,
  amountOf: (row: T) => string | number | bigint,
): Map<string, bigint> {
  const totals = new Map<string, bigint>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(String(amountOf(row))));
  }
  return totals;
}

/**
 * Computes the organisation dashboard's indicative pulse using integer minor units.
 * Refunds increase the remaining receivable; issued credits and payments reduce it.
 */
export function calculateWorkspacePulse(input: {
  currency: string;
  today: string;
  accounts: readonly PulseAccount[];
  balances: readonly PulseBalance[];
  invoices: readonly PulseInvoice[];
  payments: readonly PulsePayment[];
  credits: readonly PulseCredit[];
  refunds: readonly PulseRefund[];
  opportunities: readonly PulseOpportunity[];
}): WorkspacePulse {
  const accountIds = new Set(
    input.accounts.filter((account) => account.currency === input.currency).map((account) => account.id),
  );
  const cash = input.balances
    .filter((balance) => accountIds.has(balance.account_id))
    .reduce((total, balance) => total + BigInt(String(balance.balance_minor)), 0n);

  const paidByInvoice = sumByKey(input.payments, (row) => row.sales_document_id, (row) => row.amount_minor);
  const creditByInvoice = sumByKey(input.credits, (row) => row.credited_invoice_id, (row) => row.total_minor);
  const refundByInvoice = sumByKey(input.refunds, (row) => row.sales_document_id, (row) => row.amount_minor);

  const openInvoices = input.invoices
    .filter((invoice) => invoice.currency === input.currency)
    .map((invoice) => ({
      dueDate: invoice.due_date ?? input.today,
      outstanding: BigInt(String(invoice.total_minor))
        - (paidByInvoice.get(invoice.id) ?? 0n)
        - (creditByInvoice.get(invoice.id) ?? 0n)
        + (refundByInvoice.get(invoice.id) ?? 0n),
    }))
    .filter((invoice) => invoice.outstanding > 0n);

  const receivables = openInvoices.reduce((total, invoice) => total + invoice.outstanding, 0n);
  const overdue = openInvoices
    .filter((invoice) => invoice.dueDate < input.today)
    .reduce((total, invoice) => total + invoice.outstanding, 0n);
  const matchingOpportunities = input.opportunities.filter((item) => item.currency_code === input.currency);
  const pipeline = matchingOpportunities.reduce(
    (total, item) => total + BigInt(String(item.amount_minor)) * BigInt(item.probability) / 100n,
    0n,
  );

  const cashScore = cash > 0n ? 40 : cash === 0n ? 25 : 0;
  const receivableScore = receivables === 0n
    ? 35
    : Math.max(0, 35 - Number(overdue * 35n / receivables));
  const pipelineScore = matchingOpportunities.length === 0 ? 10 : pipeline > 0n ? 25 : 15;
  const score = accountIds.size === 0
    ? null
    : Math.max(0, Math.min(100, Math.round(cashScore + receivableScore + pipelineScore)));
  const band = score === null ? "À configurer" : score >= 75 ? "Stable" : score >= 50 ? "À surveiller" : "Vigilance";

  return {
    accountCount: accountIds.size, cash, receivables, overdue, pipeline,
    opportunityCount: matchingOpportunities.length, score,
    scoreBreakdown: {
      cash: { score: cashScore, max: 40 },
      receivables: { score: receivableScore, max: 35 },
      pipeline: { score: pipelineScore, max: 25 },
    },
    band,
  };
}
